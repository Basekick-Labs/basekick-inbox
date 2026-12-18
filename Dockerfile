# Inbox demo: Next.js standalone server.
#
# Runtime env (set on the Basekick app, never baked in):
#   DATABASE_URL      the attached Postgres (db attach)
#   REDIS_URL         the attached Redis (db attach)
#   INBOX_WEBHOOK_TOKEN  the shared secret webhook callers present
# Basekick injects BASEKICK_TASK_SECRET and BASEKICK_APP_ID itself.

FROM node:22-alpine AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=8080 \
    HOSTNAME=0.0.0.0
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs
COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/assets ./assets
USER nextjs
EXPOSE 8080
CMD ["node", "server.js"]