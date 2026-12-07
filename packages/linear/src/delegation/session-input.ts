const SESSION_INPUT_PREFIX = 'linear-session:'

export function sessionInputId(sessionId: string) {
  return `${SESSION_INPUT_PREFIX}${sessionId}`
}

export function sessionOfInput(inputId: string | undefined) {
  return inputId?.startsWith(SESSION_INPUT_PREFIX) === true
    ? inputId.slice(SESSION_INPUT_PREFIX.length)
    : undefined
}
