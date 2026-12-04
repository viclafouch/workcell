import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

// oxlint-disable-next-line typescript/strict-void-return -- promisify takes the promise form that execFile declares under util.promisify.custom
export const execFileAsync = promisify(execFile)
