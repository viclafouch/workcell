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

  return [
    `git fetch --quiet origin ${ref} && git reset --quiet --hard FETCH_HEAD`,
    `[ "$(${lockfileBlob})" = "$(cat ${INSTALLED_LOCKFILE} 2>/dev/null)" ] || { ${install} && ${lockfileBlob} > ${INSTALLED_LOCKFILE}; }`
  ]
}
