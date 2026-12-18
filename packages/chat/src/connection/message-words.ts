import { stringifyMarkdown, type Message, type Root } from 'chat'

export type WordsOf = (message: Message) => Root

export function formattedWords(message: Message) {
  return message.formatted
}

export function textOf(message: Message, wordsOf: WordsOf) {
  return stringifyMarkdown(wordsOf(message)).trimEnd()
}
