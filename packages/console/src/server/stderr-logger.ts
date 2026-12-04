import { inspect } from 'node:util'
import type { ConsoleLogger } from './console-context.ts'

export const STDERR_LOGGER: ConsoleLogger = {
  error: (bindings, message) => {
    process.stderr.write(`${message} ${inspect(bindings)}\n`)
  }
}
