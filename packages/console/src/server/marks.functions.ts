import { createServerFn } from '@tanstack/react-start'
import { integrationMarksOf } from './integration-marks.ts'

export const getIntegrationMarks = createServerFn({ method: 'GET' }).handler(
  ({ context }) => {
    return integrationMarksOf(context)
  }
)
