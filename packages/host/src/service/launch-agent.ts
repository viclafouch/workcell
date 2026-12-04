import { execFileSync } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { AsyncRetryer } from '@tanstack/pacer'

const STOP_TIMEOUT_SECONDS = 60

type LaunchAgentParams = {
  label: string
  appName: string
  workingDirectory: string
  hostArguments: readonly string[]
  environment: Readonly<Record<string, string | undefined>>
  logFileVariable?: string
}

export function defineLaunchAgent({
  label,
  appName,
  workingDirectory,
  hostArguments,
  environment,
  logFileVariable = 'LOG_FILE'
}: LaunchAgentParams) {
  const logFolder = join(homedir(), 'Library', 'Logs', appName)
  const userDomain = `gui/${userInfo().uid}`
  const serviceTarget = `${userDomain}/${label}`

  return {
    label,
    logFolder,
    currentLogPath: join(logFolder, 'current.log'),
    launchAgentPath: join(
      homedir(),
      'Library',
      'LaunchAgents',
      `${label}.plist`
    ),
    stopTimeoutSeconds: STOP_TIMEOUT_SECONDS,
    userDomain,
    serviceTarget,
    isLoaded: () => {
      try {
        execFileSync('/bin/launchctl', ['print', serviceTarget], {
          stdio: 'ignore'
        })

        return true
      } catch {
        return false
      }
    },
    plist: () => {
      const launchdLog = join(logFolder, 'launchd.log')
      const definition = {
        Label: label,
        ProgramArguments: [process.execPath, ...hostArguments],
        WorkingDirectory: workingDirectory,
        EnvironmentVariables: {
          ...Object.fromEntries(
            Object.entries(environment).filter(([, value]) => {
              return value !== undefined
            })
          ),
          [logFileVariable]: join(logFolder, 'host.log')
        },
        KeepAlive: { SuccessfulExit: false },
        ExitTimeOut: STOP_TIMEOUT_SECONDS,
        StandardOutPath: launchdLog,
        StandardErrorPath: launchdLog
      }

      return execFileSync(
        '/usr/bin/plutil',
        ['-convert', 'xml1', '-o', '-', '-'],
        { input: JSON.stringify(definition), encoding: 'utf8' }
      )
    }
  }
}

const MS_PER_SECOND = 1000

const UNLOAD_CHECK_MS = 500

const UNLOAD_MARGIN_SECONDS = 5

const READY_MESSAGE = 'The host is ready.'

const READY_TIMEOUT_SECONDS = 120

const READY_CHECKS = (READY_TIMEOUT_SECONDS * MS_PER_SECOND) / UNLOAD_CHECK_MS

const ERROR_LEVEL = 50

const hostLineSchema = z.looseObject({
  level: z.number(),
  time: z.number(),
  pid: z.number(),
  msg: z.string().optional()
})

type HostLine = z.infer<typeof hostLineSchema>

type LaunchAgent = ReturnType<typeof defineLaunchAgent>

function launchctl(args: string[]) {
  execFileSync('/bin/launchctl', args, { stdio: 'inherit' })
}

async function bootOut(launchAgent: LaunchAgent) {
  if (!launchAgent.isLoaded()) {
    return
  }

  launchctl(['bootout', launchAgent.serviceTarget])
  await new AsyncRetryer(
    async () => {
      if (launchAgent.isLoaded()) {
        throw new Error(`The service ${launchAgent.label} still stops.`)
      }
    },
    {
      backoff: 'fixed',
      baseWait: UNLOAD_CHECK_MS,
      maxAttempts:
        ((launchAgent.stopTimeoutSeconds + UNLOAD_MARGIN_SECONDS) *
          MS_PER_SECOND) /
        UNLOAD_CHECK_MS
    }
  ).execute()
}

async function linesSince(launchAgent: LaunchAgent, startedAt: number) {
  const log = await readFile(launchAgent.currentLogPath, 'utf8')

  const completeLines = log.split('\n').slice(0, -1)

  return completeLines
    .map((line) => {
      return hostLineSchema.safeParse(JSON.parse(line)).data
    })
    .filter((line): line is HostLine => {
      return line !== undefined && line.time >= startedAt
    })
}

async function waitForTheHost(launchAgent: LaunchAgent, startedAt: number) {
  const started = await new AsyncRetryer(
    async () => {
      const lines = await linesSince(launchAgent, startedAt)
      const failure = lines.find(({ level }) => {
        return level >= ERROR_LEVEL
      })
      const ready = lines.find(({ msg }) => {
        return msg === READY_MESSAGE
      })

      const outcome = failure ?? ready

      if (outcome === undefined) {
        throw new Error(
          `The host did not say "${READY_MESSAGE}" within ${READY_TIMEOUT_SECONDS} s.`
        )
      }

      return { pid: outcome.pid, failure }
    },
    {
      backoff: 'fixed',
      baseWait: UNLOAD_CHECK_MS,
      maxAttempts: READY_CHECKS
    }
  ).execute()

  if (started === undefined) {
    throw new Error(
      `The service ${launchAgent.label} gave no host to wait for.`
    )
  }

  return started
}

type ServiceCommandParams = {
  launchAgent: LaunchAgent
  command: string | undefined
  usage: string
}

export async function runServiceCommand({
  launchAgent,
  command,
  usage
}: ServiceCommandParams) {
  if (command === 'start') {
    await mkdir(dirname(launchAgent.launchAgentPath), { recursive: true })
    await mkdir(launchAgent.logFolder, { recursive: true })
    await writeFile(launchAgent.launchAgentPath, launchAgent.plist())
    await bootOut(launchAgent)
    const startedAt = Date.now()
    launchctl([
      'bootstrap',
      launchAgent.userDomain,
      launchAgent.launchAgentPath
    ])
    const { pid, failure } = await waitForTheHost(launchAgent, startedAt)

    if (failure === undefined) {
      process.stdout.write(
        `The host ${pid} is ready as the service ${launchAgent.label}. Its logs: ${launchAgent.currentLogPath}\n`
      )
    } else {
      process.stderr.write(
        `The host ${pid} logged an error at start: ${JSON.stringify(failure)}\n`
      )
      process.exitCode = 1
    }
  } else if (command === 'stop') {
    await bootOut(launchAgent)
    await rm(launchAgent.launchAgentPath, { force: true })
    process.stdout.write(
      `The service ${launchAgent.label} is stopped, and starts no more at login.\n`
    )
  } else {
    process.stderr.write(`Usage: ${usage}\n`)
    process.exitCode = 1
  }
}
