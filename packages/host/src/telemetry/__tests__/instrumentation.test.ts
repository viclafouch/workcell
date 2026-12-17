import { describe, expect, it, vi } from 'vitest'
import { context, propagation, trace } from '@opentelemetry/api'
import { startTelemetry } from '#/telemetry/instrumentation.ts'

const SPAN_CONTEXT = {
  traceId: '0af7651916cd43dd8448eb211c80319c',
  spanId: 'b7ad6b7169203331',
  traceFlags: 1
}

describe('the telemetry of the host', () => {
  it('sends the trace context to a peer, and never the baggage', async () => {
    vi.stubEnv('OTEL_TRACES_EXPORTER', 'none')
    const telemetry = startTelemetry({ serviceName: 'workcell-test' })

    try {
      const withBaggage = propagation.setBaggage(
        trace.setSpanContext(context.active(), SPAN_CONTEXT),
        propagation.createBaggage({ starter: { value: 'a person' } })
      )
      const carrier: Record<string, string> = {}
      propagation.inject(withBaggage, carrier)

      expect(Object.keys(carrier)).toStrictEqual(['traceparent'])
    } finally {
      await telemetry.shutdown()
    }
  })
})
