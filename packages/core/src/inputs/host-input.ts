const HOST_INPUT_PREFIX = 'host:'

export function hostInputId(id: string) {
  return `${HOST_INPUT_PREFIX}${id}`
}

export function isHostInputId(inputId: string) {
  return inputId.startsWith(HOST_INPUT_PREFIX)
}
