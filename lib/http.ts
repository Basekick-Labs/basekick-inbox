import 'server-only'

/** 30 writes a minute per client address, in memory (one replica). */
const WINDOW_MS = 60_000
const LIMIT = 30
const hits = new Map<string, { start: number; n: number }>()

/**
 * The client's address as the edge saw it: the LAST X-Forwarded-For hop, which
 * a client can't forge by sending its own header (as in the pos and pixels
 * examples).
 */
export function clientAddress(req: Request): string {
  const xff = req.headers.get('x-forwarded-for')
  return (xff?.split(',').pop() ?? '').trim() || 'unknown'
}

function allow(req: Request): boolean {
  const now = Date.now()
  if (hits.size > 10_000) for (const [k, v] of hits) if (now - v.start > WINDOW_MS) hits.delete(k)
  const key = clientAddress(req)
  const h = hits.get(key)
  if (!h || now - h.start > WINDOW_MS) {
    hits.set(key, { start: now, n: 1 })
    return true
  }
  h.n++
  return h.n <= LIMIT
}

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

/**
 * Runs a write: rate-limited, JSON in and out. `maxBytes` caps the request
 * body so a leaked webhook token can't flood the feed.
 */
export async function write(
  req: Request,
  fn: (body: Record<string, unknown>) => Promise<unknown>,
  maxBytes = 8_192,
): Promise<Response> {
  if (!allow(req)) return json({ error: 'Too many requests at once. Wait a minute and try again.' }, 429)
  const text = await req.text()
  if (text.length > maxBytes) return json({ error: 'That request is too large.' }, 413)
  let body: Record<string, unknown> = {}
  try {
    const parsed = text ? JSON.parse(text) : {}
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error()
    body = parsed as Record<string, unknown>
  } catch {
    return json({ error: 'The request must be a JSON object.' }, 400)
  }
  try {
    return json(await fn(body))
  } catch (err) {
    const status = (err as { status?: unknown }).status
    if (typeof status === 'number' && status >= 400 && status < 600) {
      return json({ error: (err as Error).message }, status)
    }
    console.error('inbox:', (err as Error).message)
    return json({ error: 'Something went wrong. Try again.' }, 500)
  }
}