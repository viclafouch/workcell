const GRAPHEMES = new Intl.Segmenter()

export function clipText(text: string, length: number) {
  const characters = Array.from(GRAPHEMES.segment(text), ({ segment }) => {
    return segment
  })

  return characters.length > length
    ? `${characters.slice(0, length - 1).join('')}…`
    : text
}
