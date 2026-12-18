import { connection } from 'next/server'
import { listen, MAX_STREAMS, online } from '@/lib/hub'

// Server-Sent Events: every new item and every resolve/unresolve as a JSON
// "data:" line, so open browsers stay in step without a reload.
export async function GET(req: Request) {
  await connection()
  if (online() >= MAX_STREAMS) return new Response('busy\n', { status: 503, headers: { 'Retry-After': '10' } })
  const enc = new TextEncoder()
  let stop = () => {}
  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      const send = (s: string) => {
        try {
          ctrl.enqueue(enc.encode(s))
        } catch {
          stop()
        }
      }
      const off = await listen((msg) => send(`data: ${msg}\n\n`))
      // A comment every 15 s keeps proxies from closing an idle stream.
      const beat = setInterval(() => send(': beat\n\n'), 15_000)
      stop = () => {
        clearInterval(beat)
        off()
      }
      req.signal.addEventListener('abort', () => {
        stop()
        try {
          ctrl.close()
        } catch {}
      })
      send('retry: 3000\n\n')
    },
    cancel() {
      stop()
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}