import type { WorkerView } from './worker-view.ts'

type PhaseWords = { label: string; hint: string }

export const WORKER_PHASES = {
  setup: {
    label: 'Setting up',
    hint: 'Its sandbox starts: the repository is cloned and its tools are installed.'
  },
  queued: {
    label: 'Waits for its turn',
    hint: 'Its sandbox is ready, and it waits for a free turn: the host runs a few turns at once.'
  },
  model: {
    label: 'Thinking',
    hint: 'The model writes its next step.'
  },
  tool: {
    label: 'Running',
    hint: 'It runs a command or edits a file in its sandbox.'
  },
  waiting: {
    label: 'Waits for a person',
    hint: 'It stopped to ask a person, and goes on once they answer.'
  },
  idle: {
    label: 'Asleep',
    hint: 'No turn runs. It costs nothing, and wakes up on the next message or event, such as the end of its checks.'
  },
  finished: {
    label: 'Finished',
    hint: 'Its task ended.'
  }
} as const satisfies Record<WorkerView['phase'], PhaseWords>
