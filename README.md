# Inbox demo

A live team inbox for demoing [Basekick](https://basekick.ai): people and machines post to one feed, and every item streams to every open browser in real time.

- **People:** post with a name and a message (no password — this is a demo).
- **Machines:** an external service pushes events to a public, secret-protected webhook. For the demo a scheduled task plays that part by calling the app's own webhook URL, so the whole path is exercised.
- **Live:** new items and resolve/unresolve updates arrive over Server-Sent Events; open two tabs and watch.
- **Daily digest:** a task posts a 24-hour summary each morning.

It runs on Basekick as one app, one Postgres, one Redis and two http tasks:

```
task create --app <app> --name pulse  --schedule "*/5 * * * *" --path /_basekick/pulse
task create --app <app> --name digest --schedule "0 9 * * *"   --path /_basekick/digest
```

## The webhook

`POST /api/webhook` is the public door an external service uses. It takes a shared
secret in the `x-inbox-token` header and a JSON body:

```sh
curl -X POST https://<your-app>.stl.basekick.dev/api/webhook \
  -H "Content-Type: application/json" \
  -H "x-inbox-token: $INBOX_WEBHOOK_TOKEN" \
  -d '{"source": "monitoring", "body": "Error rate back to normal: 0.2% over 5 minutes."}'
```

The secret is `INBOX_WEBHOOK_TOKEN`, set on the app with `basekick app env set`
(sealed; never in this repo). The endpoint is rate-limited and caps the body at
8 KiB, and it fails closed when the token is unset.

**Honest scope:** this is a shared-secret webhook — the shape simple services and
custom integrations use. Signature-based providers (GitHub's `X-Hub-Signature-256`,
Stripe's `Stripe-Signature`) sign payloads instead of sending a bearer header, so
they need a small adapter that verifies the signature and then calls the same
ingestion path; that adapter is not built here.

## Build yours on Basekick

This inbox is one app, one Postgres, one Redis and two tasks. Your coding agent can
ship the same on Basekick: apps, databases and scheduled tasks, from the CLI or its
MCP server. Fork this one and make it your team's feed.

**[Get early access at basekick.ai](https://basekick.ai/#early-access)**, then read [the docs](https://basekick.ai/docs) to deploy your first app.

## Run locally

```sh
npm install
# Postgres and Redis locally (any you like), then:
DATABASE_URL=postgres://postgres:pw@localhost:55433/postgres \
REDIS_URL=redis://localhost:6379 \
INBOX_WEBHOOK_TOKEN=dev-token \
npm run dev
```

The tables are created on first use. Without `DATABASE_URL` the feed is empty and
the task routes return 503.

## Limits

These keep the open demo tidy:

- 30 writes a minute per client address (the rightmost `X-Forwarded-For` hop).
- Person messages up to 2000 chars; webhook bodies up to 8 KiB.
- Items retained 90 days; the `pulse` task deletes older rows.
- At most 1000 open SSE streams.
## License

The code is MIT-licensed: see [LICENSE](LICENSE). Bundled data, fonts and models keep their own licences, which ship next to them.
