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

  const catchUp = `git fetch --quiet origin ${ref} && git reset --quiet --hard FETCH_HEAD`
  const installOnNewLockfile = `[ "$(${lockfileBlob})" = "$(cat ${INSTALLED_LOCKFILE} 2>/dev/null)" ] || { ${install} && ${lockfileBlob} > ${INSTALLED_LOCKFILE}; }`

  return {
    commands: [catchUp, installOnNewLockfile],
    labels: {
      [catchUp]: `Caught up with ${ref}`,
      [installOnNewLockfile]: 'Installed the dependencies of a new lockfile'
    }
  }
}
