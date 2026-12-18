import 'server-only'
import { readFileSync } from 'node:fs'
import { createClient, RESP_TYPES } from 'redis'

/**
 * The Basekick Redis attached as REDIS_URL. Its `rediss://` URL doesn't name
 * the CA: every app has the region's CA in the file BASEKICK_DB_CA_FILE
 * (docs: databases, "From your apps"), so the client is given that file's
 * contents and verifies the server against it.
 */

function make() {
  const url = process.env.REDIS_URL
  if (!url) throw new Error('REDIS_URL is not set')
  const caFile = process.env.BASEKICK_DB_CA_FILE
  const tls = url.startsWith('rediss://')
  const client = createClient({
    url,
    socket: tls
      ? { tls: true, ca: caFile ? readFileSync(caFile, 'utf8') : undefined, reconnectStrategy: (n) => Math.min(n * 200, 5000) }
      : { reconnectStrategy: (n) => Math.min(n * 200, 5000) },
  })
  client.on('error', (err) => console.error('redis:', err.message))
  return client
}

type Client = ReturnType<typeof make>

const g = globalThis as unknown as { __redis?: { cmd?: Promise<Client>; sub?: Promise<Client> } }
const slots = (g.__redis ??= {})

/** The command connection, shared by every request in this process. */
export function redis(): Promise<Client> {
  if (!slots.cmd) {
    const c = make()
    slots.cmd = c.connect().then(
      () => c,
      (err) => {
        slots.cmd = undefined
        throw err
      },
    )
  }
  return slots.cmd
}

/** A second connection for SUBSCRIBE: a subscribed connection can't run commands. */
export function subscriber(): Promise<Client> {
  if (!slots.sub) {
    const c = make()
    slots.sub = c.connect().then(
      () => c,
      (err) => {
        slots.sub = undefined
        throw err
      },
    )
  }
  return slots.sub
}

/** The same client, returning bulk strings as Buffers (for the canvas bytes). */
export async function redisBuffers() {
  return (await redis()).withTypeMapping({ [RESP_TYPES.BLOB_STRING]: Buffer })
}
