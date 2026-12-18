import { timingSafeEqual } from 'node:crypto'
import { ingestEvent } from '@/lib/ingest'
import { json, write } from '@/lib/http'

export const dynamic = 'force-dynamic'

/** Timing-safe compare of the presented token against the shared secret. */
function authorized(req: Request): boolean {
  const secret = process.env.INBOX_WEBHOOK_TOKEN
  if (!secret) return false // fail closed when the token is unset
  const got = req.headers.get('x-inbox-token') ?? ''
  const a = Buffer.from(got)
  const b = Buffer.from(secret)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

// The public webhook door: an external service POSTs {source, body} here with
// the shared secret in x-inbox-token. The pulse task plays the part of that
// service by calling this URL over HTTP, so the demo exercises this path.
export async function POST(req: Request) {
  if (!authorized(req)) return json({ error: 'Unauthorized.' }, 401)
  return write(
    req,
    async (body) => {
      const source = typeof body.source === 'string' ? body.source : ''
      const message = typeof body.body === 'string' ? body.body : ''
      const item = await ingestEvent(source, message)
      return { item }
    },
    8_192,
  )
}