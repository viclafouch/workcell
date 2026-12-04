import { isCardElement, type CardElement } from 'chat'
import { z } from 'zod'
import { defineActivityType, type StreamChunk } from '@tanstack/ai'
import { activityContentOf } from '@workcell/core'

const cardSchema = z.object({ card: z.custom<CardElement>(isCardElement) })

export const cardActivity = defineActivityType({
  activityType: 'workcell.card',
  contentSchema: cardSchema
})

export function cardOfChunk(chunk: StreamChunk) {
  return cardSchema.safeParse(
    activityContentOf(cardActivity.activityType, chunk)
  ).data?.card
}
