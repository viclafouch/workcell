import { EventType, type StreamChunk } from '@tanstack/ai'

export function activityContentOf(activityType: string, chunk: StreamChunk) {
  return chunk.type === EventType.ACTIVITY_SNAPSHOT &&
    chunk.activityType === activityType
    ? chunk.content
    : undefined
}
