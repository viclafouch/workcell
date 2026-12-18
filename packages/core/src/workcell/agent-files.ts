import type { AnyTextAdapter } from '@tanstack/ai'
import { sendFiles, type ReadAgentFile } from '#/files/send-files.ts'
import { createMessageReader } from '#/inputs/message-files.ts'
import type { OpenWorkcellParams, WorkcellLogger } from './options.ts'

type AgentFilesParams = {
  files: OpenWorkcellParams['files']
  secretValues: readonly string[]
  logger: WorkcellLogger
}

export function agentFiles({ files, secretValues, logger }: AgentFilesParams) {
  return {
    messageReaderOf: (model: AnyTextAdapter) => {
      return createMessageReader({
        modalities: model.inputModalities,
        options: files?.read,
        logger: logger.child({ module: 'files' })
      })
    },
    sendFilesFrom: (readFile: ReadAgentFile) => {
      return files?.sent === undefined
        ? []
        : [sendFiles({ sentFiles: files.sent, readFile, secretValues })]
    }
  }
}

export type AgentFiles = ReturnType<typeof agentFiles>
