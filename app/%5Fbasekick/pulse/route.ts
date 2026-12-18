import { prune, hasDatabase } from '@/lib/db'
import { fromBasekick } from '@/lib/task-auth'

// The pulse task: POST /_basekick/pulse, signed by Basekick, every 5 minutes.
// The edge refuses /_basekick/ from the internet; the signature is checked
// anyway, as anything on the app's network could call it.
//
// This plays the part of an external service: it POSTs one simulated event to
// the app's OWN public webhook URL over HTTP, so the demo exercises the real
// ingestion path (HTTP -> edge -> token check -> Postgres -> Redis -> SSE)
// rather than calling ingest in-process. It also prunes items past retention.
export async function POST(req: Request) {
  if (!fromBasekick(req, '/_basekick/pulse')) return new Response('forbidden\n', { status: 403 })

  const publicUrl = process.env.INBOX_PUBLIC_URL
  const token = process.env.INBOX_WEBHOOK_TOKEN
  const parts: string[] = []

  if (publicUrl && token) {
    const ev = sampleEvent()
    try {
      const res = await fetch(`${publicUrl.replace(/\/$/, '')}/api/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-inbox-token': token },
        body: JSON.stringify({ source: ev.source, body: ev.body }),
        signal: AbortSignal.timeout(10_000),
      })
      parts.push(`webhook=${res.status}`)
    } catch (err) {
      parts.push(`webhook=error:${(err as Error).message}`)
    }
  } else {
    parts.push('webhook=skipped(no INBOX_PUBLIC_URL/INBOX_WEBHOOK_TOKEN)')
  }

  if (hasDatabase()) {
    const removed = await prune(90)
    parts.push(`pruned=${removed}`)
  }

  return new Response(parts.join(' ') + '\n', { status: 200, headers: { 'Content-Type': 'text/plain' } })
}

/** A realistic machine event, cycled so the feed doesn't repeat one line. */
const EVENTS: { source: string; body: string }[] = [
  { source: 'github', body: 'Deploy to production finished: main@' + shortHash() + ' is live.' },
  { source: 'stripe', body: 'Payment succeeded: $49.00 from a new subscriber.' },
  { source: 'monitoring', body: 'Error rate back to normal: 0.2% over the last 5 minutes.' },
  { source: 'ci', body: 'Build #482 passed: 128 tests, 41s.' },
  { source: 'github', body: 'New issue opened: "Query is slow on large ranges".' },
  { source: 'uptime', body: 'All 6 monitored endpoints answered within 300 ms.' },
]
let i = 0
function sampleEvent() {
  const ev = EVENTS[i % EVENTS.length]
  i++
  return ev
}
function shortHash() {
  return Math.random().toString(16).slice(2, 9)
}