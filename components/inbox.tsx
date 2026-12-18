'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BTN_PRIMARY, INPUT, CHIP } from './ui'

/** Mirrors the server Item shape (db.ts is server-only, so restated here). */
type Item = {
  id: string
  kind: 'person' | 'machine'
  source: string
  body: string
  createdAt: string
  resolved: boolean
  resolvedAt: string | null
}

const FILTERS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'people', label: 'People' },
  { key: 'machines', label: 'Machines' },
  { key: 'open', label: 'Open' },
  { key: 'resolved', label: 'Resolved' },
]

function timeAgo(iso: string): string {
  const then = new Date(iso).getTime()
  const s = Math.max(0, Math.floor((Date.now() - then) / 1000))
  if (s < 60) return `${s}s ago`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

export function Inbox() {
  const [items, setItems] = useState<Item[]>([])
  const [filter, setFilter] = useState('all')
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [posting, setPosting] = useState(false)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastVisited, setLastVisited] = useState<string | null>(null)
  const [newIds, setNewIds] = useState<Set<string>>(new Set())
  const hydrated = useRef(false)

  const upsert = useCallback((item: Item) => {
    setItems((prev) => (prev.some((it) => it.id === item.id) ? prev : [item, ...prev]))
  }, [])

  // Restore the viewer's name and last-visit marker.
  useEffect(() => {
    try {
      setName(localStorage.getItem('inboxName') ?? '')
      setLastVisited(localStorage.getItem('inboxLastVisited'))
    } catch {}
    hydrated.current = true
  }, [])

  // Initial load.
  useEffect(() => {
    let live = true
    fetch('/api/items')
      .then((r) => r.json())
      .then((d) => {
        if (live && Array.isArray(d.items)) setItems(d.items)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  // Live updates over SSE: new items and resolve/unresolve.
  useEffect(() => {
    const es = new EventSource('/api/stream')
    es.onopen = () => setConnected(true)
    es.onmessage = (e) => {
      try {
        const ev = JSON.parse(e.data)
        if (ev.type === 'item') {
          upsert(ev.item)
          setNewIds((prev) => new Set(prev).add(ev.item.id))
        } else if (ev.type === 'resolve') {
          setItems((prev) =>
            prev.map((it) =>
              it.id === ev.id
                ? { ...it, resolved: ev.resolved, resolvedAt: ev.resolved ? new Date().toISOString() : null }
                : it,
            ),
          )
        }
      } catch {}
    }
    es.onerror = () => setConnected(false)
    return () => es.close()
  }, [upsert])

  const unread = useMemo(() => {
    if (!lastVisited) return 0
    const t = new Date(lastVisited).getTime()
    return items.filter((it) => new Date(it.createdAt).getTime() > t).length
  }, [items, lastVisited])

  const markRead = useCallback(() => {
    const now = new Date().toISOString()
    try {
      localStorage.setItem('inboxLastVisited', now)
    } catch {}
    setLastVisited(now)
  }, [])

  const post = useCallback(async () => {
    const src = name.trim()
    const msg = message.trim()
    if (!src || !msg || posting) return
    setPosting(true)
    setError(null)
    try {
      const res = await fetch('/api/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: src, message: msg }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error ?? 'Could not post.')
      try {
        localStorage.setItem('inboxName', src)
      } catch {}
      upsert(d.item)
      setNewIds((prev) => new Set(prev).add(d.item.id))
      setMessage('')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setPosting(false)
    }
  }, [name, message, posting, upsert])

  const toggleResolve = useCallback(async (item: Item) => {
    try {
      await fetch('/api/items/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, resolved: !item.resolved }),
      })
    } catch {}
  }, [])

  const visible = useMemo(() => {
    switch (filter) {
      case 'people':
        return items.filter((it) => it.kind === 'person')
      case 'machines':
        return items.filter((it) => it.kind === 'machine')
      case 'open':
        return items.filter((it) => !it.resolved)
      case 'resolved':
        return items.filter((it) => it.resolved)
      default:
        return items
    }
  }, [items, filter])

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
      {/* Intro */}
      <div className="relative overflow-hidden rounded-2xl border border-line bg-surface p-6 shadow-[var(--shadow-card)] sm:p-8">
        <div className="dot-field pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative">
          <h1 className="text-3xl font-bold tracking-tighter text-ink sm:text-4xl">The team inbox</h1>
          <p className="mt-2 max-w-xl text-body">
            People and machines post to one feed. Everything streams live to everyone here — open this page in two
            tabs and watch.
          </p>
          <p className="mt-3 flex items-center gap-2 font-mono text-xs uppercase tracking-[0.12em] text-muted">
            <span
              className={`inline-block h-2 w-2 rounded-full ${connected ? 'bg-accent animate-[pulse-dot_2.4s_ease-in-out_infinite]' : 'bg-line-strong'}`}
              aria-hidden="true"
            />
            {connected ? 'Live' : 'Connecting…'}
            {unread > 0 && (
              <button onClick={markRead} className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-accent-strong hover:bg-accent hover:text-white">
                {unread} new · mark read
              </button>
            )}
          </p>
        </div>
      </div>

      {/* Compose */}
      <div className="card mt-6 p-5 sm:p-6">
        <div className="grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-[0.08em] text-muted">Name</span>
            <input
              className={INPUT}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              maxLength={60}
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-[0.08em] text-muted">Message</span>
            <input
              className={INPUT}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') post()
              }}
              placeholder="Say something to the team…"
              maxLength={2000}
            />
          </label>
          <button className={BTN_PRIMARY} onClick={post} disabled={posting || !name.trim() || !message.trim()}>
            {posting ? 'Posting…' : 'Post'}
          </button>
        </div>
        {error && <p className="mt-3 text-sm text-down">{error}</p>}
      </div>

      {/* Filters */}
      <div className="mt-6 flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`${CHIP} ${
              filter === f.key ? 'bg-ink text-white' : 'border border-line-strong bg-white/70 text-body hover:border-accent/50 hover:text-ink'
            }`}
          >
            {f.label}
          </button>
        ))}
        <span className="ml-auto font-mono text-xs text-muted">{visible.length} shown</span>
      </div>

      {/* Feed */}
      <ul className="mt-4 space-y-3">
        {visible.length === 0 && (
          <li className="card p-6 text-center text-body">Nothing here yet. Post something, or wait for the next machine event.</li>
        )}
        {visible.map((item) => (
          <li
            key={item.id}
            className={`card p-4 sm:p-5 ${newIds.has(item.id) ? 'item-in' : ''} ${item.resolved ? 'opacity-60' : ''}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-[0.1em] ${
                      item.kind === 'person' ? 'bg-sky-soft text-ink' : 'bg-accent-soft text-accent-strong'
                    }`}
                  >
                    <span className={`inline-block h-1.5 w-1.5 rounded-full ${item.kind === 'person' ? 'bg-sky' : 'bg-accent'}`} aria-hidden="true" />
                    {item.kind === 'person' ? 'Person' : 'Machine'}
                  </span>
                  <span className="truncate text-sm font-semibold text-ink">{item.source}</span>
                  <span className="font-mono text-xs text-muted">{timeAgo(item.createdAt)}</span>
                </div>
                <p className="mt-2 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-body">{item.body}</p>
              </div>
              <button
                onClick={() => toggleResolve(item)}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors duration-200 ${
                  item.resolved
                    ? 'border-line-strong bg-white/70 text-muted hover:border-accent/50 hover:text-ink'
                    : 'border-accent/40 bg-accent-soft text-accent-strong hover:bg-accent hover:text-white'
                }`}
              >
                {item.resolved ? 'Reopen' : 'Resolve'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}