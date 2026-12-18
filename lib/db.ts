import 'server-only'
import { Pool } from 'pg'

/**
 * Postgres: `items`, one row per message a person posts or a machine event a
 * webhook (or the pulse task) ingests. The table is made on first use.
 */

let pool: Pool | null = null
let ready: Promise<void> | null = null

export function hasDatabase(): boolean {
  return Boolean(process.env.DATABASE_URL)
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS items (
  id          bigserial   PRIMARY KEY,
  kind        text        NOT NULL CHECK (kind IN ('person','machine')),
  source      text        NOT NULL,
  body        text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  resolved    boolean     NOT NULL DEFAULT false,
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS items_created_at_idx ON items (created_at DESC);
`

export type Item = {
  id: string
  kind: 'person' | 'machine'
  source: string
  body: string
  createdAt: string
  resolved: boolean
  resolvedAt: string | null
}

export async function db(): Promise<Pool> {
  if (!pool) {
    // The attached URL carries sslmode and the CA, as db attach writes it.
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, idleTimeoutMillis: 30_000 })
    pool.on('error', (err) => console.error('pg pool:', err.message))
  }
  if (!ready) {
    ready = pool.query(SCHEMA).then(
      () => undefined,
      (err) => {
        ready = null
        throw err
      },
    )
  }
  await ready
  return pool
}

export async function listItems(limit = 100): Promise<Item[]> {
  const p = await db()
  const { rows } = await p.query(
    `SELECT id, kind, source, body, created_at, resolved, resolved_at
       FROM items ORDER BY created_at DESC, id DESC LIMIT $1`,
    [limit],
  )
  return rows.map((r) => ({
    id: String(r.id),
    kind: r.kind,
    source: r.source,
    body: r.body,
    createdAt: r.created_at.toISOString(),
    resolved: r.resolved,
    resolvedAt: r.resolved_at ? r.resolved_at.toISOString() : null,
  }))
}

export async function resolveItem(id: string, resolved: boolean): Promise<void> {
  const p = await db()
  await p.query('UPDATE items SET resolved = $2, resolved_at = CASE WHEN $2 THEN now() ELSE NULL END WHERE id = $1', [
    id,
    resolved,
  ])
}

/** Delete items older than the retention window; called by the pulse task. */
export async function prune(days: number): Promise<number> {
  const p = await db()
  const { rowCount } = await p.query("DELETE FROM items WHERE created_at < now() - ($1 || ' days')::interval", [
    String(days),
  ])
  return rowCount ?? 0
}