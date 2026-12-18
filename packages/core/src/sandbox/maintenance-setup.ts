const PNPM_LOCKFILE = 'pnpm-lock.yaml'

const PNPM_INSTALL_WITHOUT_ITS_METADATA =
  'pnpm install --frozen-lockfile --prefer-offline && pnpm cache delete > /dev/null'

const GIT_THAT_KNOWS_A_FILE_BY_ITS_SIZE_AND_TIME =
  'git -c core.checkStat=minimal -c core.trustctime=false'

const INSTALLED_LOCKFILE = '"$HOME/.workcell-installed-lockfile"'

type MaintenanceSetupParams = {
  ref: string
  lockfile: string
  install: string
}

export function maintenanceSetup({
  ref,
  lockfile,
  install
}: MaintenanceSetupParams) {
  const lockfileBlob = `git rev-parse HEAD:${lockfile}`

  const catchUp = `git fetch --quiet origin ${ref} && ${GIT_THAT_KNOWS_A_FILE_BY_ITS_SIZE_AND_TIME} reset --quiet --hard FETCH_HEAD`
  const installOnNewLockfile = `[ "$(${lockfileBlob})" = "$(cat ${INSTALLED_LOCKFILE} 2>/dev/null)" ] || { ${install} && ${lockfileBlob} > ${INSTALLED_LOCKFILE}; }`

  return {
    lockfile,
    commands: [catchUp, installOnNewLockfile],
    labels: {
      [catchUp]: `Caught up with ${ref}`,
      [installOnNewLockfile]: 'Installed the dependencies of a new lockfile'
    }
  }
}

export function pnpmMaintenance({ ref }: Pick<MaintenanceSetupParams, 'ref'>) {
  return maintenanceSetup({
    ref,
    lockfile: PNPM_LOCKFILE,
    install: PNPM_INSTALL_WITHOUT_ITS_METADATA
  })
}
