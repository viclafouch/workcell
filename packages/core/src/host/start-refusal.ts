export class StartRefusalError extends Error {
  readonly details: Record<string, unknown>

  constructor(message: string, details: Record<string, unknown>) {
    super(message)
    this.name = 'StartRefusalError'
    this.details = details
  }
}
