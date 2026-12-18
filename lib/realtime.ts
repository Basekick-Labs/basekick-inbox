import 'server-only'
import { redis } from './redis'

/**
 * Publishes an event to the Redis `inbox` channel. lib/hub.ts fans it out to
 * the open SSE streams. Events are JSON: a new item or a resolve/unresolve.
 */
export type RealtimeEvent =
  | { type: 'item'; item: import('./db').Item }
  | { type: 'resolve'; id: string; resolved: boolean }

export async function publish(event: RealtimeEvent): Promise<void> {
  const r = await redis()
  await r.publish('inbox', JSON.stringify(event))
}