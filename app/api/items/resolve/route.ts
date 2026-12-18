import { resolveItem } from '@/lib/db'
import { publish } from '@/lib/realtime'
import { json, write } from '@/lib/http'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  return write(req, async (body) => {
    const id = typeof body.id === 'string' ? body.id : ''
    const resolved = body.resolved === true
    if (!/^[0-9]{1,15}$/.test(id)) throw Object.assign(new Error('Not found.'), { status: 404 })
    await resolveItem(id, resolved)
    // Publish so every open stream updates, and browsers never drift.
    await publish({ type: 'resolve', id, resolved })
    return { id, resolved }
  })
}