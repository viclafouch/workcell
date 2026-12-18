import {
  basicAuthorization,
  bearerAuthorization,
  credentialPlaceholder,
  type CredentialRule,
  type SandboxEgress
} from '@workcell/egress'

export const GITHUB_SECRET_NAMES = ['GITHUB_TOKEN'] as const

const [GITHUB_TOKEN_NAME] = GITHUB_SECRET_NAMES

export const GITHUB_TOKEN_PLACEHOLDER = credentialPlaceholder(GITHUB_TOKEN_NAME)

export const GITHUB_HOSTS = [
  'github.com',
  'api.github.com',
  'codeload.github.com',
  'objects.githubusercontent.com',
  'results-receiver.actions.githubusercontent.com',
  'productionresultssa(\\d+).blob.core.windows.net'
]

const GIT_OVER_HTTPS = basicAuthorization('x-access-token')

const GITHUB_API_RULE: CredentialRule = {
  secret: GITHUB_TOKEN_NAME,
  hostname: 'api.github.com',
  header: 'authorization',
  value: bearerAuthorization
}

function gitRule(
  repository: string,
  route: Pick<CredentialRule, 'pathname' | 'methods'> = {}
): CredentialRule {
  return {
    secret: GITHUB_TOKEN_NAME,
    hostname: 'github.com',
    header: 'authorization',
    value: GIT_OVER_HTTPS,
    ...route,
    pathname: `/${repository}{.git}?${route.pathname ?? '/*'}`
  }
}

function gitFetchRules(repository: string) {
  return [
    gitRule(repository, { pathname: '/info/refs', methods: ['GET'] }),
    gitRule(repository, { pathname: '/git-upload-pack', methods: ['POST'] })
  ]
}

export function githubWorkerEgress(repository: string): SandboxEgress {
  return {
    allowedHosts: GITHUB_HOSTS,
    credentials: [gitRule(repository), GITHUB_API_RULE]
  }
}

export function githubReadEgress(
  repositories: readonly string[]
): SandboxEgress {
  return {
    allowedHosts: GITHUB_HOSTS,
    credentials: repositories.flatMap(gitFetchRules)
  }
}
