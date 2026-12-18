import type { PullRequestEvent } from './pull-request-event.ts'
import type { PullRequestWatcherParams } from './watched-worker.ts'
import { recordMerge } from './worker-records.ts'

type ActionHandlerParams = Pick<
  PullRequestWatcherParams,
  | 'github'
  | 'wakeWorker'
  | 'updateWorker'
  | 'finishWorker'
  | 'recordIntervention'
> &
  Required<Pick<PullRequestWatcherParams, 'postLine'>>

export function actionHandler({
  github,
  wakeWorker,
  postLine,
  updateWorker,
  finishWorker,
  recordIntervention
}: ActionHandlerParams) {
  return async (threadId: string, { inputId, action }: PullRequestEvent) => {
    switch (action.type) {
      case 'wake': {
        const { delivery, message, intervention } = action

        if (intervention !== undefined) {
          await recordIntervention({ threadId, intervention })
        }

        await wakeWorker({ threadId, inputId, message, delivery })

        return true
      }
      case 'post': {
        await postLine({ threadId, inputId, line: action.line })

        return true
      }
      case 'merge': {
        const { request } = action
        await updateWorker({
          threadId,
          metadata: { hostMerge: { head: request.sha } }
        })
        await recordMerge({
          updateWorker,
          threadId,
          head: request.sha,
          merge: await github.requestMerge(request)
        })

        return true
      }
      case 'intervene': {
        await recordIntervention({
          threadId,
          intervention: action.intervention
        })

        return true
      }
      case 'finish': {
        const { report, outcome, intervention } = action

        return finishWorker(
          intervention === undefined
            ? { threadId, report, outcome }
            : { threadId, report, outcome, intervention }
        )
      }
    }
  }
}
