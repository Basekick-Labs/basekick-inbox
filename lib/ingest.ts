import 'server-only'
import { db, type Item } from './db'
import { publish } from './realtime'

/**
 * One ingestion path for machine events: validate, insert into Postgres,
 * publish to Redis so every open SSE stream shows it. The webhook endpoint is
 * the public door; the pulse task reaches this same door over HTTP, so the
 * demo exercises the real path rather than calling this in-process.
 */

export type Ingested = Item

const MAX_SOURCE = 60
const MAX_BODY = 2000

export function ingestError(message: string, status: number): Error & { status: number } {
  const e = new Error(message) as Error & { status: number }
  e.status = status
  return e
}

export async function ingestEvent(source: string, body: string): Promise<Ingested> {
  const src = source.trim().slice(0, MAX_SOURCE)
  const txt = body.trim().slice(0, MAX_BODY)
  if (!src) throw ingestError('A source is required.', 400)
  if (!txt) throw ingestError('A body is required.', 400)

  const p = await db()
  const { rows } = await p.query(
    `INSERT INTO items (kind, source, body) VALUES ('machine', $1, $2)
     RETURNING id, kind, source, body, created_at, resolved, resolved_at`,
    [src, txt],
  )
  const item: Ingested = {
    id: String(rows[0].id),
    kind: rows[0].kind,
    source: rows[0].source,
    body: rows[0].body,
    createdAt: rows[0].created_at.toISOString(),
    resolved: rows[0].resolved,
    resolvedAt: rows[0].resolved_at ? rows[0].resolved_at.toISOString() : null,
  }
  await publish({ type: 'item', item })
  return item
}

export async function createPerson(source: string, body: string): Promise<Ingested> {
  const src = source.trim().slice(0, MAX_SOURCE)
  const txt = body.trim().slice(0, MAX_BODY)
  if (!src) throw ingestError('A name is required.', 400)
  if (!txt) throw ingestError('A message is required.', 400)

  const p = await db()
  const { rows } = await p.query(
    `INSERT INTO items (kind, source, body) VALUES ('person', $1, $2)
     RETURNING id, kind, source, body, created_at, resolved, resolved_at`,
    [src, txt],
  )
  const item: Ingested = {
    id: String(rows[0].id),
    kind: rows[0].kind,
    source: rows[0].source,
    body: rows[0].body,
    createdAt: rows[0].created_at.toISOString(),
    resolved: rows[0].resolved,
    resolvedAt: rows[0].resolved_at ? rows[0].resolved_at.toISOString() : null,
  }
  await publish({ type: 'item', item })
  return item
}