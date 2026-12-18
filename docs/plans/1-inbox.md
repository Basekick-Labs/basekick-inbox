# Inbox: a live team feed where people and machines post

## Goal

A shared team inbox on Basekick. People and machines post to one live feed:

- **People:** anyone types a name and a message.
- **Machines:** an external service pushes an event to a public, secret-protected webhook endpoint. For the demo a scheduled task plays the part of that service by calling the app's **own public webhook URL**, so the whole path (HTTP → edge → auth → ingest → Postgres → Redis → SSE) is genuinely exercised, not short-circuited in-process.

Every new item streams to every open browser in real time.

## Why this example

The existing examples each show one database and a scheduled task. None shows:

- **Webhooks** — data arriving from *outside* Basekick through a public door.
- **Real-time fan-out of distinct items to many users** (Pixels shows pub/sub, but to one shared canvas, not a feed of discrete messages).
- **People and machines sharing one feed.**

Inbox shows all three in one small app, so a visitor sees Basekick run a collaborative, integration-driven application, not a dashboard.

## Shape

Project `inbox` in the owner's org.

| Piece | What | Cost |
|---|---|---|
| App `inbox` | Next.js 16 (standalone) using basekick.ai's tokens, fonts, logo and header/footer treatment. Serves `/` (the feed), `/healthz`, `/api/items`, `/api/items/resolve`, `/api/webhook`, `/api/stream`, and two `/_basekick/` task paths. One replica (`Recreate`), so the in-memory SSE hub reaches everyone. | small plan ($5/mo) |
| Postgres `inbox-db` (small) | `items`, one row per message or event | $5/mo |
| Redis `inbox-redis` (small) | pub/sub channel `inbox` for live fan-out | $5/mo |
| http task `pulse`, `*/5 * * * *` | Calls `POST /_basekick/pulse`; the handler POSTs one simulated event to the app's own public `/api/webhook` with the webhook secret (the external service's door), then prunes items past retention | $1/mo |
| http task `digest`, `0 9 * * *` | Calls `POST /_basekick/digest`; posts a daily summary item | $1/mo |

Total: **$17/mo**. The `digest` task is the simplest piece; the feed lives on `pulse` + the webhook.

## Features

### The feed

- One reverse-chronological list of items. Each item: `kind` (`person` or `machine`), `source` (a person's name, or a webhook source like `pulse`), `body`, `created_at`, `resolved`, `resolved_at`.
- Filters: All, People, Machines, Open, Resolved.
- Unread counter: items newer than the viewer's last visit (a cookie).
- Resolve / unresolve toggle per item.
- Live: new items animate in at the top over the SSE stream; the unread counter ticks up without a reload.
- `body` is always rendered as text, never as HTML.

### Posting (people)

- A compose box: name + message. The name is remembered in localStorage. No password: this is a demo, name-based identity like the other examples.
- Rate limit to keep the open demo tidy: 30 writes/min per client address, message up to 2000 chars. "Client address" is the **rightmost** `X-Forwarded-For` hop — the one the edge appends, which a client can't forge (as in the pos and pixels examples).

### Webhooks (machines)

- `POST /api/webhook` accepts `{ "source": "...", "body": "..." }` with a shared secret in the `x-inbox-token` header, checked with a timing-safe compare against `INBOX_WEBHOOK_TOKEN`. Fail closed when the token is unset. Rate-limited (30/min per client address) with a body cap (8 KiB), so a leaked token can't flood the feed.
- One `ingestEvent()` function is used by the webhook endpoint; the `pulse` task reaches it by calling this public door over HTTP, so the demo exercises the real ingestion path: HTTP → edge → token check → insert into Postgres → publish to Redis.
- **Honest scope:** this is a shared-secret webhook, the shape simple services and custom integrations use. The README shows a `curl` example. Signature-based providers (GitHub's `X-Hub-Signature-256`, Stripe's `Stripe-Signature`) sign payloads instead of sending a bearer header, so they need a small adapter in front of `ingestEvent()`; the README says so and does not claim they work out of the box.
- **Secret lifecycle:** `INBOX_WEBHOOK_TOKEN` and `INBOX_PUBLIC_URL` are set with `app env set` (sealed, never on a command line, never in the repo). Rotating means re-running `app env set` with a new value.

### Real-time

- Redis pub/sub channel `inbox`. `lib/redis.ts` is the pixels client verbatim: the attached URL is `rediss://` and the region CA is read from `BASEKICK_DB_CA_FILE`, so TLS verifies.
- `lib/hub.ts` fans the channel out to the open SSE streams (one SUBSCRIBE, one replica).
- `GET /api/stream` is a Server-Sent Events endpoint; each new item **and each resolve/unresolve** is sent as a `data:` line, so open browsers never drift; a comment every 15 s keeps proxies from closing an idle stream.

### Daily digest

- The `digest` task at 09:00 UTC inserts a `machine` item summarizing the previous 24 h: counts by kind, resolved vs open, and the busiest source.

## API

| Route | Method | What | Guard |
|---|---|---|---|
| `/api/items` | GET | list items (optional `filter`) | — |
| `/api/items` | POST | post a person message | rate limit, 2000-char cap |
| `/api/items/resolve` | POST | `{id, resolved}` | rate limit |
| `/api/webhook` | POST | ingest a machine event | `x-inbox-token`, rate limit, 8 KiB cap |
| `/api/stream` | GET | SSE feed | `MAX_STREAMS` |
| `/_basekick/pulse` | POST | simulate an event + prune | task signature |
| `/_basekick/digest` | POST | daily summary | task signature |
| `/healthz` | GET | liveness | — |

Both `/_basekick/` handlers verify the Basekick task signature (`lib/task-auth.ts`, copied from status: HMAC over v1/appId/POST/path/run/time, ±5 min, run-ID dedupe) even though the edge refuses `/_basekick/` from the internet — anything on the app's network could call them.

## Design

- basekick.ai "Aurora field" tokens (`app/tokens.css`, identical to the status and pos examples), Geist fonts, the Basekick logo, and the header/footer treatment from those examples.
- The feed is the page: a header with the logo and the app name, the compose box, a filter row with the unread count, and the live list. Cards use the shared `shadow-card`, `rounded-2xl`, `border-line` language.
- The Dockerfile mirrors status's: `node:22-alpine`, standalone output, `PORT=8080`, `EXPOSE 8080`, non-root `nextjs` user.

## Data model

```sql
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
```

Tables are created on first use, as in the status and pos examples.

## Deploy

1. **Repo:** public `Basekick-Labs/basekick-inbox`, since `app deploy --repo` is public-only today. It holds no secrets or infrastructure details.
2. **Order** (each step a dry run first):
   1. `project create inbox`
   2. `app create` from a public listening image, then `app deploy --repo`
   3. `db create inbox-db` (postgres) and `db create inbox-redis` (redis)
   4. `db attach` them as `DATABASE_URL` and `REDIS_URL`
   5. `app env set` `INBOX_WEBHOOK_TOKEN` (a fresh random value) and `INBOX_PUBLIC_URL` (the app's own `*.stl.basekick.dev` URL from step 2)
   6. `task create` `pulse` and `digest`
3. **Fixtures:** none in production; the `pulse` task keeps the feed alive. A local `INBOX_FIXTURE=1` exists for development screenshots only.
4. **Domain:** a `basekick.ai` domain is refused by design (the same guard as status). The app's own `*.stl.basekick.dev` URL is the demo URL; a Cloudflare redirect can be added later, as for status.

## Limits

- 30 writes/min per client address (rightmost `X-Forwarded-For` hop); person message up to 2000 chars; webhook body up to 8 KiB.
- Items retained 90 days; the `pulse` task deletes older rows. Note: retention rides on `pulse`, so if that task is paused the table grows — acceptable for a demo, and the feed is bounded well under 30k rows at 90 days.
- At most 1000 open SSE streams (Pixels' `MAX_STREAMS`).

## Out of scope

- Real authentication (name-based identity only).
- Signature-verified providers (GitHub/Stripe) out of the box — an adapter is documented, not built.
- Assignments, labels, multiple inboxes or teams.
- Email or push notifications.
- An admin UI.