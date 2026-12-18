import { db, hasDatabase } from '@/lib/db'
import { ingestEvent } from '@/lib/ingest'
import { fromBasekick } from '@/lib/task-auth'

// The digest task: POST /_basekick/digest, signed by Basekick, daily at 09:00
// UTC. It posts one machine item summarizing the previous 24 hours. The edge
// refuses /_basekick/ from the internet; the signature is checked anyway.
export async function POST(req: Request) {
  if (!fromBasekick(req, '/_basekick/digest')) return new Response('forbidden\n', { status: 403 })
  if (!hasDatabase()) return new Response('no database\n', { status: 503 })

  const p = await db()
  const stats = await p.query<{ person_n: string; machine_n: string; resolved_n: string; total: string }>(
    `SELECT
       COUNT(*) FILTER (WHERE kind = 'person')   AS person_n,
       COUNT(*) FILTER (WHERE kind = 'machine')  AS machine_n,
       COUNT(*) FILTER (WHERE resolved)          AS resolved_n,
       COUNT(*)                                  AS total
     FROM items
     WHERE created_at >= now() - interval '24 hours'`,
  )
  const top = await p.query<{ source: string; n: string }>(
    `SELECT source, COUNT(*) AS n FROM items
      WHERE created_at >= now() - interval '24 hours'
      GROUP BY source ORDER BY n DESC, source ASC LIMIT 1`,
  )
  const r = stats.rows[0]
  const total = Number(r?.total ?? 0)
  const person = Number(r?.person_n ?? 0)
  const machine = Number(r?.machine_n ?? 0)
  const resolved = Number(r?.resolved_n ?? 0)
  const busiest = top.rows[0]

  const body =
    total === 0
      ? 'Daily digest: a quiet day — nothing came in over the last 24 hours.'
      : `Daily digest: ${total} item${total === 1 ? '' : 's'} in the last 24 hours — ${person} from people, ${machine} from machines. ${resolved} resolved. Busiest source: ${busiest?.source ?? '—'} (${busiest?.n ?? 0}).`

  await ingestEvent('digest', body)
  return new Response(`digest=ok total=${total}\n`, { status: 200, headers: { 'Content-Type': 'text/plain' } })
}