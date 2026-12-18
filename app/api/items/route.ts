import { hasDatabase, listItems } from '@/lib/db'
import { createPerson } from '@/lib/ingest'
import { json, write } from '@/lib/http'

export const dynamic = 'force-dynamic'

const FILTERS = new Set(['all', 'people', 'machines', 'open', 'resolved'])

export async function GET(req: Request) {
  const filter = new URL(req.url).searchParams.get('filter') ?? 'all'
  if (!FILTERS.has(filter)) return json({ error: 'Unknown filter.' }, 400)
  // Without a database the feed is simply empty (local development).
  const items = hasDatabase() ? await listItems() : []
  const filtered = items.filter((it) => {
    switch (filter) {
      case 'people':
        return it.kind === 'person'
      case 'machines':
        return it.kind === 'machine'
      case 'open':
        return !it.resolved
      case 'resolved':
        return it.resolved
      default:
        return true
    }
  })
  return json({ items: filtered })
}

export async function POST(req: Request) {
  return write(req, async (body) => {
    const source = typeof body.source === 'string' ? body.source : ''
    const message = typeof body.message === 'string' ? body.message : ''
    const item = await createPerson(source, message)
    return { item }
  })
}