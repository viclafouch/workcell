import type {
  HarnessUser,
  PendingWait,
  SubmitInput
} from '@tanstack/ai-harness'
import { HOST_USER } from '#/host/access.ts'
import type { MessageFile, MessageReader } from '#/inputs/message-files.ts'
import { FILES_ANSWER } from '#/prompts/worker.ts'
import {
  interventionOfAnswer,
  recordIntervention,
  type NewIntervention,
  type WorkerHost
} from './interventions.ts'
import { personInputId } from './person-turn.ts'

const REJECTED_BY_A_PERSON =
  'A person rejected this call. Go on without it, with the calls that the rules allow.'

export type StopWorkerParams = { threadId: string; user: HarnessUser }

export type MessageWorkerParams = {
  threadId: string
  sender: HarnessUser
  inputId: string
  message: string
  files?: readonly MessageFile[]
}

export type WorkerApproval = {
  threadId: string
  waitId: string
  approver: HarnessUser
  answer: 'once' | 'reject'
}

function turnWaitsOf(waits: readonly PendingWait[]) {
  return waits.filter(({ turn }) => {
    return turn === true
  })
}

function answersOf(waits: readonly PendingWait[], message: string) {
  return turnWaitsOf(waits).map(({ waitId, kind }) => {
    return {
      interruptId: waitId,
      status: 'resolved' as const,
      payload: kind === 'approval' ? { answer: 'reject', message } : message
    }
  })
}

function approvalAnswers(
  waits: readonly PendingWait[],
  askedWaitId: string,
  answer: WorkerApproval['answer']
) {
  const asked = waits.find(({ waitId, turn }) => {
    return waitId === askedWaitId && turn === true
  })
  const payload =
    answer === 'once' ? { answer } : { answer, message: REJECTED_BY_A_PERSON }

  return waits
    .filter(({ turn, kind, runId }) => {
      return turn === true && kind === 'approval' && runId === asked?.runId
    })
    .map(({ waitId }) => {
      return { interruptId: waitId, status: 'resolved' as const, payload }
    })
}

type WorkerInput = {
  threadId: string
  user: HarnessUser
  input: SubmitInput
  inputId: string
}

export async function submitInput(
  { host, harness }: WorkerHost,
  { threadId, user, input, inputId }: WorkerInput
) {
  const receipt = await host.submit({
    harness,
    threadId,
    user,
    input,
    inputId
  })

  if (receipt.status === 'rejected' && receipt.reason === 'conflict') {
    return false
  }

  if (receipt.status === 'rejected') {
    throw new Error(
      `The worker of the thread ${threadId} refused the input ${inputId}: ${receipt.reason}.`
    )
  }

  await host.resumePending({ harnesses: [harness] })

  return true
}

type WorkerMessageOptions = WorkerHost & { readMessage: MessageReader }

async function readWorkerMessage(
  { host, harness, readMessage }: WorkerMessageOptions,
  { threadId, sender, files = [] }: MessageWorkerParams,
  text: string
) {
  if (files.length === 0) {
    return text
  }

  await using session = await host.open(harness, { threadId, user: sender })

  return await readMessage({ session, text, files })
}

function interventionOfMessage(
  { sender, inputId, message }: MessageWorkerParams,
  pendingWaits: readonly PendingWait[]
): NewIntervention {
  const [answeredWait] = turnWaitsOf(pendingWaits)
  const kindAndCause =
    answeredWait === undefined
      ? { kind: 'message' as const, cause: message || undefined }
      : interventionOfAnswer(answeredWait)

  return { id: personInputId(inputId), by: sender.id, ...kindAndCause }
}

export async function sendWorkerMessage(
  options: WorkerMessageOptions,
  params: MessageWorkerParams
) {
  const { threadId, sender, inputId, message, files = [] } = params
  const view = await options.host.observe(options.harness, {
    user: HOST_USER,
    threadId
  })
  const { pendingWaits } = await view.snapshot()
  await recordIntervention(options, {
    threadId,
    intervention: interventionOfMessage(params, pendingWaits)
  })
  const answers = answersOf(
    pendingWaits,
    message === '' && files.length > 0 ? FILES_ANSWER : message
  )

  if (answers.length === 0) {
    await submitInput(options, {
      threadId,
      user: sender,
      input: {
        op: 'steer',
        message: await readWorkerMessage(options, params, message)
      },
      inputId: personInputId(inputId)
    })

    return
  }

  await submitInput(options, {
    threadId,
    user: sender,
    input: { op: 'resolve', resume: answers },
    inputId: personInputId(inputId)
  })

  if (files.length > 0) {
    await submitInput(options, {
      threadId,
      user: sender,
      input: {
        op: 'followUp',
        message: await readWorkerMessage(options, params, '')
      },
      inputId: personInputId(`${inputId}:files`)
    })
  }
}

export class InvalidAnswerError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidAnswerError'
  }
}

export type AnswerWaitParams = {
  threadId: string
  waitId: string
  person: HarnessUser
  answer: string
}

export async function answerWorkerWait(
  options: WorkerMessageOptions,
  { threadId, waitId, person, answer }: AnswerWaitParams
) {
  const view = await options.host.observe(options.harness, {
    user: HOST_USER,
    threadId
  })
  const { pendingWaits } = await view.snapshot()
  const wait = pendingWaits.find((candidate) => {
    return candidate.waitId === waitId
  })

  if (wait === undefined) {
    return false
  }

  if (wait.kind !== 'approval') {
    await sendWorkerMessage(options, {
      threadId,
      sender: person,
      inputId: `answer:${waitId}`,
      message: answer
    })

    return true
  }

  if (answer !== 'approve' && answer !== 'reject') {
    throw new InvalidAnswerError(
      `The wait ${waitId} is an approval: answer approve or reject.`
    )
  }

  return answerWorkerApproval(options, {
    threadId,
    waitId,
    approver: person,
    answer: answer === 'approve' ? 'once' : 'reject'
  })
}

export async function answerWorkerApproval(
  workerHost: WorkerHost,
  { threadId, waitId, approver, answer }: WorkerApproval
) {
  const view = await workerHost.host.observe(workerHost.harness, {
    user: HOST_USER,
    threadId
  })
  const { pendingWaits } = await view.snapshot()
  const resume = approvalAnswers(pendingWaits, waitId, answer)
  const askedWait = pendingWaits.find((wait) => {
    return wait.waitId === waitId
  })

  if (resume.length === 0 || askedWait === undefined) {
    return false
  }

  const approvalId = `approval:${waitId}`
  await recordIntervention(workerHost, {
    threadId,
    intervention: {
      id: approvalId,
      by: approver.id,
      ...interventionOfAnswer(askedWait)
    }
  })

  return submitInput(workerHost, {
    threadId,
    user: approver,
    input: { op: 'resolve', resume },
    inputId: approvalId
  })
}

export async function stopWorkerTurn(
  { host, harness }: WorkerHost,
  { threadId, user }: StopWorkerParams
) {
  const view = await host.observe(harness, { user: HOST_USER, threadId })
  const { status, pendingWaits, activeOperations } = await view.snapshot()
  const recordStop = async (stopped: string, cause?: string) => {
    await recordIntervention(
      { host, harness },
      {
        threadId,
        intervention: {
          id: `stop:${stopped}`,
          kind: 'stop',
          by: user.id,
          cause
        }
      }
    )
  }

  if (status === 'running') {
    const [operation] = activeOperations

    if (operation !== undefined) {
      await recordStop(operation.id)
    }

    const receipt = await host.submit({
      harness,
      threadId,
      user,
      input: { op: 'cancel', operationId: operation?.id }
    })

    return receipt.status !== 'rejected'
  }

  const turnWaits = turnWaitsOf(pendingWaits)
  const [firstWait] = turnWaits

  if (firstWait === undefined) {
    return false
  }

  await recordStop(firstWait.waitId, firstWait.message)

  return submitInput(
    { host, harness },
    {
      threadId,
      user,
      input: {
        op: 'resolve',
        resume: turnWaits.map(({ waitId }) => {
          return { interruptId: waitId, status: 'cancelled' as const }
        })
      },
      inputId: `stop:${firstWait.waitId}`
    }
  )
}
