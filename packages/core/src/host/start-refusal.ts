export abstract class StartRefusalError extends Error {
  abstract readonly details: Record<string, unknown>

  constructor(message: string) {
    super(message)
    this.name = 'StartRefusalError'
  }
}
