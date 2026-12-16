const pluralRules = new Intl.PluralRules('en')

const counts = new Intl.NumberFormat('en')

export const formatCount = (count: number) => {
  return counts.format(count)
}

export const countOf = (count: number, one: string, other: string) => {
  return `${formatCount(count)} ${pluralRules.select(count) === 'one' ? one : other}`
}

const ordinalRules = new Intl.PluralRules('en', { type: 'ordinal' })

const ORDINAL_SUFFIXES = {
  zero: 'th',
  one: 'st',
  two: 'nd',
  few: 'rd',
  many: 'th',
  other: 'th'
} as const satisfies Record<Intl.LDMLPluralRule, string>

export const formatOrdinal = (count: number) => {
  return `${formatCount(count)}${ORDINAL_SUFFIXES[ordinalRules.select(count)]}`
}
