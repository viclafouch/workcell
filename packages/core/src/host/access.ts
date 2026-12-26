import type {
  AccessAction,
  AuthorizeInput,
  HarnessAccess,
  HarnessUser
} from '@tanstack/ai-harness'
import type { AcceptAllowedSendersParams } from './allowed-senders.ts'

export const HOST_USER: HarnessUser = { id: 'workcell/host' }

const VIEWER: HarnessUser = { id: 'workcell/viewer' }

const VIEWER_ACTIONS: readonly AccessAction[] = ['read', 'list']

const PERSON_ACTIONS: readonly AccessAction[] = [
  'read',
  'list',
  'send',
  'configure'
]

const OWN_RUN_ACTIONS: readonly AccessAction[] = ['answer', 'cancel']

type WorkcellAccessParams = AcceptAllowedSendersParams & {
  personOfToken?: (token: string) => HarnessUser | undefined
}

const BEARER = /^Bearer (?<token>\S+)$/u

export function personOfRequest(
  request: Request,
  personOfToken: WorkcellAccessParams['personOfToken']
) {
  const authorization = request.headers.get('authorization')

  if (authorization === null) {
    return VIEWER
  }

  const token = BEARER.exec(authorization)?.groups?.token

  return token === undefined ? null : (personOfToken?.(token) ?? null)
}

export function workcellAccess({
  starterIds,
  isColleagueThread,
  personOfToken
}: WorkcellAccessParams): HarnessAccess {
  const reachesThread = ({ user, session }: AuthorizeInput) => {
    return (
      isColleagueThread?.(session.threadId) === true ||
      session.members.some(({ userId }) => {
        return userId === user.id
      })
    )
  }

  return {
    getUser: ({ request }) => {
      return personOfRequest(request, personOfToken)
    },
    rules: {
      isAllowed: (input) => {
        const { user, action, run } = input

        if (user.id === HOST_USER.id || starterIds.includes(user.id)) {
          return true
        }

        if (user.id === VIEWER.id) {
          return VIEWER_ACTIONS.includes(action)
        }

        if (action === 'send') {
          return true
        }

        if (OWN_RUN_ACTIONS.includes(action)) {
          return (
            reachesThread(input) &&
            (run === undefined ? action === 'cancel' : run.userId === user.id)
          )
        }

        return PERSON_ACTIONS.includes(action) && reachesThread(input)
      }
    }
  }
}
