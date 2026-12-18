import type { SandboxDefinition, SandboxProvider } from '@tanstack/ai-sandbox'
import type { Prebuild } from '@workcell/core'
import { dockerPrebuild } from './docker-prebuild.ts'
import {
  proxiedDockerSandbox,
  type ProxiedDockerSandboxParams
} from './proxied-docker-sandbox.ts'

type PrebuiltDockerSandboxParams = {
  docker: Omit<ProxiedDockerSandboxParams, 'prebuildImage'>
  tag: string
  define: (provider: SandboxProvider) => SandboxDefinition
  version: Prebuild['version']
}

export function prebuiltDockerSandbox({
  docker,
  tag,
  define,
  version
}: PrebuiltDockerSandboxParams) {
  const provider = proxiedDockerSandbox({ ...docker, prebuildImage: tag })
  const sandbox = define(provider)

  return {
    provider,
    sandbox,
    prebuild: dockerPrebuild({
      tag,
      baseImage: docker.image,
      build: define(proxiedDockerSandbox(docker)),
      refresh: sandbox,
      version,
      logger: docker.logger
    })
  }
}
