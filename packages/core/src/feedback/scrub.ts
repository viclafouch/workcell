const CREDENTIAL =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)|\b(?:sk[-_]|rk_live_|gh[pousr]_|github_pat_|glpat-|xox[abprs]-|lin_(?:api|oauth)_)[\w-]{8,}|\bnpm_[A-Za-z\d]{36}\b|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\beyJ[\w-]+\.[\w-]+\.[\w-]+|\bauthorization\s*[:=]\s*(?:(?:bearer|basic|token)\s+)?\S+|\b(?:api[_ -]?key|password|secret|token)\s*[:=]\s*\S{8,}|\b(?:bearer|basic)\s+[\w.~+/=-]{3,}/giu

const EMAIL = /[\w.!#$%&'*+/=?^`{|}~-]+@[A-Za-z\d-]+(?:\.[A-Za-z\d-]+)+/gu

const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"'`]+/gu

const HOME_PATH = /(?:~\/|\/home\/|\/Users\/|[A-Za-z]:\\Users\\)\S+/gu

const PATH = /(?:^|(?<=[\s("'`=]))(?:\.{0,2}\/[\w.@-]+)+\/?/gu

const SIGNED_PARAM =
  /^(?:x-(?:amz|goog)-.+|sig|signature|token|access_token|key|credential|policy|expires|se|sp|sv|sr|skoid)$/iu

function withoutSignature(link: string) {
  if (!URL.canParse(link)) {
    return link
  }

  const url = new URL(link)
  const isSigned = [...url.searchParams.keys()].some((name) => {
    return SIGNED_PARAM.test(name)
  })

  return isSigned ? `${url.origin}${url.pathname}` : link
}

export function scrubReportText(text: string) {
  return text
    .replaceAll(CREDENTIAL, '[credential removed]')
    .replaceAll(EMAIL, '[email]')
    .replaceAll(URL_IN_TEXT, withoutSignature)
}

function wordsOf(name: string) {
  return new RegExp(`\\b${RegExp.escape(name)}\\b`, 'giu')
}

export function scrubForProvider(text: string, names: readonly string[]) {
  const named = names.reduce((scrubbed, name) => {
    return name === '' ? scrubbed : scrubbed.replace(wordsOf(name), '[name]')
  }, scrubReportText(text))

  return named
    .replaceAll(URL_IN_TEXT, '[link]')
    .replaceAll(HOME_PATH, '[path]')
    .replaceAll(PATH, '[path]')
}
