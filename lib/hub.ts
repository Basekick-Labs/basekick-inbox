import 'server-only'
import { subscriber } from './redis'

/**
 * Fans the Redis `inbox` channel out to this process's open streams: one
 * SUBSCRIBE for all of them. The app runs one replica, so this reaches
 * everyone (the same assumption the Pixels example makes).
 */
type Listener = (msg: string) => void

const g = globalThis as unknown as { __hub?: { listeners: Set<Listener>; started?: Promise<void> } }
const hub = (g.__hub ??= { listeners: new Set() })

export const MAX_STREAMS = 1000

function start(): Promise<void> {
  hub.started ??= (async () => {
    const sub = await subscriber()
    await sub.subscribe('inbox', (msg) => {
      for (const l of hub.listeners) l(msg)
    })
  })().catch((err) => {
    hub.started = undefined
    throw err
  })
  return hub.started
}

export async function listen(l: Listener): Promise<() => void> {
  await start()
  hub.listeners.add(l)
  return () => hub.listeners.delete(l)
}

export function online(): number {
  return hub.listeners.size
}