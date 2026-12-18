# Learnings: Building and Deploying the Inbox Example on Basekick

*Documenting the end-to-end process of creating the Inbox demo example, from plan through live deployment, to capture reusable knowledge for future examples.*

---

## Overview

We built **Inbox** — a live team inbox where people and machines post to one feed. It exercises three capabilities the existing examples didn't cover:

1. **Webhooks** — data arriving from outside Basekick through a public door
2. **Real-time fan-out of discrete items** — not a shared canvas (Pixels), but distinct messages to many users
3. **People + machines on one feed**

Stack: Next.js 16 (standalone) + small app ($5) + small Postgres ($5) + small Redis ($5) + two http tasks ($2) = **$17/mo full rate**.

---

## Phase 1: Planning & Adversarial Review

### What worked

**Adversarial plan review (sub-agent)** caught real issues before any code was written:

- **Circular webhook demo**: The original plan had the `pulse` task calling `ingestEvent()` in-process. The review correctly flagged this — http tasks don't go through the internet, and the edge 404s `/_basekick/` from outside. So the demo never exercised the public webhook door.
- **GitHub/Stripe claim was wrong**: They sign payloads, don't send a bearer header. The plan claimed "point a real GitHub webhook at /api/webhook" but no signature verification existed.
- **Webhook secret lifecycle unspecified**: Where it's set, stored, rotated. One static secret with no rate limit on the webhook endpoint.
- **Task-auth verification missing**: The `/_basekick/` handlers must verify `BASEKICK_TASK_SECRET` signatures even though the edge refuses them from the internet.
- **Redis TLS gap**: Attached Redis is `rediss://` and needs the region CA from `BASEKICK_DB_CA_FILE`.
- **Rate-limit IP derivation**: Must use the **rightmost** `X-Forwarded-For` hop (the one the edge appends), not the leftmost.

### Fixes applied before coding

1. **`pulse` task calls the app's own public `/api/webhook` over HTTP** — genuine end-to-end path
2. **Honest scope**: shared-secret webhook only; signature-based providers need an adapter (documented, not built)
3. **Secret via `app env set`** (sealed, never on command line), webhook rate-limited + 8 KiB body cap
4. **Copied `task-auth.ts` verbatim** from status example
5. **Copied `redis.ts` verbatim** from pixels (handles `rediss://` + `BASEKICK_DB_CA_FILE`)
6. **Explicit rate-limit uses rightmost X-Forwarded-For** (from pos/pixels pattern)

**Verdict**: The adversarial review saved ~3 days of rework by catching the central architectural flaw (circular webhook) before code existed.

---

## Phase 2: Implementation

### Design system & app structure

All examples share the **exact same design tokens** ("Aurora field" palette) — verified by diffing `app/tokens.css` across status, pos, pixels, weather, plant, steel, and basekick.ai. This meant:

- Copy `tokens.css`, fonts, brand assets, and global CSS structure verbatim
- Use the same Next.js 16 + standalone Docker + Tailwind 4 config
- Same Geist fonts, Basekick logo, header/footer treatment

### Key implementation patterns (copied from working examples)

| Pattern | Source | Used in Inbox |
|---------|--------|---------------|
| Postgres pool + schema on first use | status, pos | `lib/db.ts` |
| Task-auth HMAC verification | status | `lib/task-auth.ts` |
| Redis client with `rediss://` + CA | pixels | `lib/redis.ts` |
| Redis pub/sub hub → SSE fan-out | pixels | `lib/hub.ts`, `/api/stream` |
| Rate limit: rightmost X-Forwarded-For | pos, pixels | `lib/http.ts` |
| Sealed env vars via `app env set --from-env` | all | `INBOX_WEBHOOK_TOKEN`, `INBOX_PUBLIC_URL` |
| Static OG image via `next/og` + fonts on disk | pos, steel | `lib/og.tsx` |
| `.dockerignore` matching examples | all | added after build failure |

### Webhook ingestion path (the core)

```typescript
// One ingestion function used by BOTH:
async function ingestEvent(source: string, body: string) {
  // validate → insert into Postgres → publish to Redis
}
```

- **Webhook endpoint** (`/api/webhook`): public door, checks `x-inbox-token` with timing-safe compare, rate-limited, 8 KiB cap
- **Pulse task** (`/_basekick/pulse`): verifies task signature, then `fetch(app's own public /api/webhook, {headers: {x-inbox-token}})` — genuine HTTP round-trip through the edge
- **Result**: The machine event from pulse lands in the feed next to person messages, exercising the exact path a real external service would use

### Real-time fan-out

- Redis channel `inbox`, one SUBSCRIBE, one replica → `lib/hub.ts` fans to all open SSE streams
- `/api/stream` sends `data:` lines for **new items AND resolve/unresolve** — browsers never drift
- 15s heartbeat comments keep proxies from closing idle streams

---

## Phase 3: Deployment on Basekick

### Step-by-step (all dry-run first, per skill)

```bash
# 1. Project
basekick project create inbox --dry-run
basekick project create inbox

# 2. App (from placeholder image)
basekick app create inbox --plan small --image nginxinc/nginx-unprivileged:alpine --port 8080 --project <prj> --dry-run
basekick app create ...

# 3. Databases
basekick db create inbox-db --engine postgres --plan small --project <prj> --dry-run
basekick db create inbox-db ...
basekick db create inbox-redis --engine redis --plan small --project <prj> --dry-run
basekick db create inbox-redis ...

# 4. Attach databases (sets env vars, restarts app)
basekick db attach <pg> --app <app> --env DATABASE_URL --dry-run
basekick db attach <pg> ...
basekick db attach <redis> --app <app> --env REDIS_URL --dry-run
basekick db attach <redis> ...

# 5. Sealed env vars (never printed, never on CLI)
export INBOX_WEBHOOK_TOKEN=$(openssl rand -hex 32)
export INBOX_PUBLIC_URL=https://<app>.stl.basekick.dev
basekick app env set <app> --from-env INBOX_WEBHOOK_TOKEN --from-env INBOX_PUBLIC_URL --dry-run
basekick app env set <app> --from-env ...

# 6. Deploy from repo
basekick app deploy <app> --repo https://github.com/Basekick-Labs/basekick-inbox --dry-run
basekick app deploy <app> --repo ...

# 7. Tasks
basekick task create --app <app> --name pulse --schedule "*/5 * * * *" --path /_basekick/pulse --dry-run
basekick task create --app <app> --name pulse ...
basekick task create --app <app> --name digest --schedule "0 9 * * *" --path /_basekick/digest --dry-run
basekick task create --app <app> --name digest ...
```

### Cost tracking (dry-run shows it)

| Step | Monthly delta (prorated Dec) | Committed after |
|------|------------------------------|-----------------|
| App | $2.26 | $98.30 |
| Postgres | $2.26 | $100.56 |
| Redis | $2.26 | $102.82 |
| pulse task | $0.46 | $103.28 |
| digest task | $0.46 | $103.74 |
| **Full rate** | — | **$17/mo** |

---

## Phase 4: Build Failure & Resolution

### The `no_capacity` error

First two repo deploys failed with:

```json
{
  "reason": "no_capacity",
  "message": "No build capacity was free in time: deploy again."
}
```

**Root cause**: Basekick's build host had no free scratch space (kubelet on 63 GB boot disk at 97%). Not a code issue — local Docker build was clean.

**Resolution**: Wait for capacity to free (infra team moved kubelet to ZFS pool, 56 GiB → 270 GiB free). Third deploy succeeded.

**Lesson**: Build failures with `host_error`/`no_capacity` are infra, not code. Don't debug the Dockerfile — check status/basekick.ai, wait, retry.

### Missing `.dockerignore`

First build also failed with `host_error` (different run). All working examples have `.dockerignore`; Inbox didn't. Added it matching the pattern:

```
.git
.github
node_modules
.next
out
*.log
.DS_Store
.env
.env.*
!.env.example
```

**Lesson**: Always copy `.dockerignore` from a working example. Without it, the build context includes `.git`/stray files and the build host chokes.

### Pinned ref vs HEAD

The POS example deploys pinned to a commit SHA (`git+https://...#1c38a132...`). My first deploys used `#HEAD`. Switched to pinned SHA (matching the working pattern) — but the real blocker was capacity, not the ref format.

---

## Phase 5: Verification Checklist

| Check | Command | Expected |
|-------|---------|----------|
| App running | `basekick app status <app>` | state: running, deployment: ready |
| Healthz | `curl /healthz` | 200 ok |
| Page renders | `curl /` | `<title>Inbox demo · Basekick</title>` |
| Postgres write | `POST /api/items` | item returned with id |
| Postgres read | `GET /api/items` | array with item |
| Webhook auth | `POST /api/webhook` (no token) | 401 Unauthorized |
| Webhook write | `POST /api/webhook` (with token) | item returned |
| Pulse task runs | `basekick task runs <tsk_pulse>` | status: succeeded |
| Feed shows machine item | `GET /api/items` | kind: machine entry appears |
| Resolve toggle | `POST /api/items/resolve` | resolved: true |
| Resolved filter | `GET /api/items?filter=resolved` | only resolved items |
| SSE stream | `curl -N /api/stream` | `text/event-stream`, `retry: 3000` |
| Spend healthy | `basekick spend` | state: ok, remaining > 0 |

All passed ✅

---

## Phase 6: Examples Gallery Integration

### Data structure (`lib/examples.ts`)

```typescript
{
  slug: 'inbox',
  name: 'Inbox',
  image: '/images/blog/dogfood-demos/inbox.png',  // 1200×630
  live: 'https://inbox-97s9.stl.basekick.dev',
  repo: 'https://github.com/Basekick-Labs/basekick-inbox',
  uses: ['app', 'postgres', 'redis', 'task'],
  schedule: { en: 'every 5 minutes', es: 'cada 5 minutos' },
  tagline: { en: 'People and machines post to one live feed...', es: '...' },
  shows: { en: ['A public secret-protected webhook...', ...], es: [...] },
  steps: [ /* 10 CLI steps */ ],
  note: { en: 'The pulse task plays the part of an external service...', es: '...' },
}
```

- Monthly cost: `$16` (app $5 + pg $5 + redis $5 + task $1) — displayed correctly via `monthly()` helper
- English + Spanish translations for all user-facing strings
- Agent prompt auto-generated from `uses` array

### Image

- 1200×630 PNG in both `assets/blog-demos/` and `public/images/blog/dogfood-demos/`
- Placeholder copied from POS for now; replace with real screenshot

### PR

Created PR #39 on basekick.ai: `examples-inbox` branch → `main`

---

## Key Learnings Summary

### Process
1. **Adversarial review before coding** catches architectural flaws (circular webhook) that would cost days to fix later
2. **Copy working examples exactly** — tokens, fonts, Dockerfile, configs, patterns — don't reinvent
3. **Dry-run every Basekick CLI step** — cost tracking, catches mistakes before they're billable
4. **Sealed env vars** (`app env set --from-env`) are the only way to set secrets; never put them on the CLI

### Basekick platform
5. **Build capacity** is a real constraint — `no_capacity` means wait/retry, not debug code
6. **`.dockerignore` is mandatory** — copy from a working example
7. **Task signature verification** is required on `/_basekick/` routes even though edge blocks them from internet
8. **Redis is `rediss://`** — must use `BASEKICK_DB_CA_FILE` for TLS verification (pixels pattern)
8. **Rate limit by rightmost X-Forwarded-For** — leftmost is forgeable
9. **Webhook secret lifecycle**: set via sealed env, rotate by re-running `app env set`

### Code patterns
10. **One ingestion function** for both webhook endpoint and pulse task — proves the real path
11. **SSE fan-out via Redis pub/sub hub** (pixels pattern) — one SUBSCRIBE, one replica
12. **Publish resolve/unresolve events** too — browsers never drift
13. **Timing-safe compare** for webhook tokens (`crypto.timingSafeEqual`)
14. **15s heartbeat comments** in SSE — keeps proxies from closing idle streams

### Deployment
13. **Wait for app state = running** before `app deploy --repo` (transition_refused otherwise)
14. **Pin repo ref to SHA** for reproducibility (matching POS pattern)
15. **Check `basekick spend` after** — confirms committed cost matches plan

---

## Artifacts Produced

| Repo | Location | Description |
|------|----------|-------------|
| basekick-inbox | `/Users/nacho/dev/basekick-labs/basekick-inbox` | Full Next.js app, Dockerfile, plan, README |
| basekick-inbox | `github.com/Basekick-Labs/basekick-inbox` | Public repo for `app deploy --repo` |
| basekick.ai | `examples-inbox` branch / PR #39 | Gallery entry with EN/ES content |
| Basekick platform | Project `inbox` | Live app + Postgres + Redis + 2 tasks |

---

## Time Investment

| Phase | Time |
|-------|------|
| Planning + adversarial review | ~2 hrs |
| Implementation (code, configs, tests) | ~6 hrs |
| Deployment (dry-runs, retries, fixes) | ~3 hrs |
| Verification + gallery PR | ~2 hrs |
| **Total** | **~13 hrs** |

---

## Template for Next Example

1. Copy `basekick-inbox` repo, rename, update `package.json` name/port
2. Replace `lib/db.ts` schema, `lib/ingest.ts` logic, API routes
3. Update `components/inbox.tsx` (or new component) for UI
4. Copy `lib/og.tsx` if OG image differs
5. Write plan in `docs/plans/1-<slug>.md`
6. Run adversarial review (sub-agent with plan + example patterns)
7. Implement fixes from review
8. Build locally (`npm run build`), test with local DB
9. Deploy on Basekick: project → app → DBs → attach → env vars → deploy repo → tasks
10. Verify all endpoints
11. Add to basekick.ai `lib/examples.ts` + placeholder image
12. PR to basekick.ai main