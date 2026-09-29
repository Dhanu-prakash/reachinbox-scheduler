# ReachInbox Scheduler

ReachInbox Scheduler is a campaign email scheduler. Users sign in with Google, choose a configured sender, schedule messages to recipients, track email state, search indexed email content, and optionally receive hourly-limit alerts in Slack.

## Architecture

```text
Browser (Next.js)
  └── Express API ── PostgreSQL (users, campaigns, senders, email state)
        ├── BullMQ Queue ── Redis ── BullMQ Worker ── SMTP/Ethereal
        ├── Elasticsearch (email search index)
        └── Slack OAuth/token + rate-limit notifications
```

PostgreSQL is the source of truth. Campaign rows and their scheduled email rows are committed in one database transaction. BullMQ jobs are added after commit, with a deterministic job ID for each email. Redis and PostgreSQL are not one distributed transaction: startup recovery reconciles scheduled database rows with queue jobs.

## Tech stack

- Next.js, React, TypeScript, Tailwind CSS
- Express and TypeScript
- PostgreSQL with Prisma
- BullMQ and Redis
- Nodemailer with Ethereal SMTP
- Elasticsearch
- Google OAuth and Slack OAuth
- Docker Compose for local PostgreSQL, Redis, and Elasticsearch

## Prerequisites

- Node.js and npm
- Docker with Docker Compose
- Google OAuth client credentials for sign-in
- Optional Slack app credentials for Slack notifications
- One or more Ethereal SMTP accounts for email sending

## Local setup

### 1. Start PostgreSQL, Redis, and Elasticsearch

From the repository root:

```bash
docker compose up -d postgres redis elasticsearch
```

The Compose file publishes PostgreSQL on `5432`, Redis on `6379`, and Elasticsearch on `9200`, and uses named volumes for local persistence.

### 2. Configure backend environment

Copy `.env.example` to `backend/.env` and replace the placeholders. Do not commit `.env` or real credentials. The defaults in the example correspond to the local Docker Compose services.

### 3. Generate Prisma Client and apply migrations

From `backend/`:

```bash
npm install
npx prisma generate --config prisma7.config.ts
npx prisma migrate deploy --config prisma7.config.ts
```

For local schema development, `npx prisma migrate dev --config prisma7.config.ts` can create/apply a migration.

### 4. Start the backend API

From `backend/`:

```bash
npm run dev
```

### 5. Start the email worker

In a separate terminal, from `backend/`:

```bash
npm run worker
```

The worker connects to the same Redis instance as the API queue and runs scheduled-email recovery at startup.

### 6. Start the frontend

In a separate terminal, from `frontend/`:

```bash
npm install
npm run dev
```

The frontend uses `NEXT_PUBLIC_API_URL`, defaulting to `http://localhost:5000`. The project uses system fonts and does not fetch fonts during production build.

## Environment variables

The complete safe template is in `.env.example`.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_HOST`, `REDIS_PORT` | Redis connection |
| `ELASTICSEARCH_URL` | Elasticsearch endpoint |
| `PORT`, `FRONTEND_URL`, `NEXT_PUBLIC_API_URL` | API/frontend addresses |
| `JWT_SECRET` | Signing key for the authentication cookie token; use a long random value |
| `WORKER_CONCURRENCY` | Maximum concurrent worker jobs; defaults to 5 |
| `MIN_EMAIL_DELAY_MS` | Shared Redis-enforced minimum spacing between sends; defaults to 2000 ms |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Legacy single-sender SMTP configuration |
| `SMTP_SENDERS` | Optional JSON mapping of sender email identities to SMTP configurations |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Google sign-in configuration |
| `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_REDIRECT_URI` | Slack OAuth configuration |

The hourly limit is selected per campaign in the compose form; its default is 200 emails per hour. Never put actual credentials in `.env.example` or source control.

## Google OAuth

Create a Google OAuth web client and register:

```text
http://localhost:5000/api/auth/google/callback
```

Set the client ID and secret in `backend/.env`. The app requests the user’s basic profile and email. OAuth state is random, stored in Redis with a short expiration, bound to the initiating browser session, and consumed once before code exchange.

## Slack OAuth and channel setup

Create a Slack app, enable OAuth, add the `chat:write` bot scope, and register:

```text
http://localhost:5000/api/slack/oauth/callback
```

Set Slack client ID and secret in `backend/.env`. From the dashboard, choose **Connect Slack**. After authorization, select a destination channel ID in Slack, invite the app to that channel, and save the channel ID in the dashboard. Each user’s OAuth token and notification channel are stored with that user’s Slack connection. Reconnecting updates the token; disconnecting revokes it where possible and removes the stored connection.

When the user reaches a campaign hourly limit, the worker uses that user’s stored token and channel to call Slack `chat.postMessage`. If Slack is not connected or no channel is configured, the notification is skipped and email scheduling continues.

## SMTP and Ethereal

Create one or more Ethereal test accounts and configure their SMTP host, port, TLS setting, username, and password. A single account can use the legacy `SMTP_*` settings.

For multiple sender identities, set `SMTP_SENDERS` to a JSON object keyed by the exact email address stored in the `Sender` record. Example shape (replace placeholders; these are not real credentials):

```json
{
  "sender1@example.com": {
    "host": "smtp.ethereal.email",
    "port": 587,
    "secure": false,
    "user": "ethereal-user-1",
    "pass": "ethereal-password-1",
    "from": "sender1@example.com"
  },
  "sender2@example.com": {
    "host": "smtp.ethereal.email",
    "port": 587,
    "secure": false,
    "user": "ethereal-user-2",
    "pass": "ethereal-password-2",
    "from": "sender2@example.com"
  }
}
```

`Email.senderId` loads the related `Sender`; the sender email selects the matching SMTP authentication configuration. Changing only the `From` header does not select a different SMTP account. SMTP credentials remain in environment configuration, not the Sender table.

## Campaign scheduling flow

1. The authenticated user selects a sender, enters recipients, subject/body, start time, minimum delay, and hourly limit.
2. Text recipients may be entered one per line or comma-separated. CSV is parsed locally in the browser; accepted formats are one email per row or a column named `email`. CSV recipients merge with text entries, invalid addresses are rejected, and duplicate addresses are removed.
3. The API validates input and sender ownership, then commits the campaign and all email records in one PostgreSQL transaction.
4. After commit, scheduled email documents are indexed in Elasticsearch on a best-effort basis and delayed BullMQ jobs are added using persisted `scheduledAt` values.
5. The worker atomically claims each `SCHEDULED` row, enforces Redis rate limits, sends through the selected sender’s SMTP account, then persists and indexes the resulting status.

## BullMQ, Redis, rate limits, and retries

BullMQ stores delayed jobs in Redis; no cron service is used. PostgreSQL remains authoritative for each email’s status and scheduled time. Job IDs use the persisted email ID, and a unique campaign/recipient idempotency key prevents duplicate recipient records within a campaign.

The Redis Lua limiter uses per-user keys and atomic operations, so concurrent workers share the same hourly count and minimum-spacing state. If the hourly limit is reached, the worker schedules the email for the next UTC hour boundary. Minimum-delay events are also rescheduled without changing the persisted original scheduled timestamp. Rate-limit permits are counted before SMTP delivery, so SMTP failures can consume a permit.

Campaign and recovery jobs use three attempts with exponential backoff starting at two seconds. Intermediate SMTP failures return the email to `SCHEDULED` and rethrow for BullMQ retry. The final failure persists `FAILED` and the error. Successful sends persist `SENT`.

## Restart recovery and idempotency

On worker startup, recovery scans PostgreSQL `SCHEDULED` rows. Existing waiting, delayed, active, or prioritized jobs are retained; missing jobs are added with their email ID as job ID. Failed queue jobs are removed and recreated. `PROCESSING` rows older than ten minutes are reset to `SCHEDULED` and requeued.

PostgreSQL commit and Redis enqueue are not atomic. A queue failure after commit can leave a scheduled row temporarily without a queue job; immediate reconciliation and worker startup recovery repair that gap. The worker’s atomic database claim prevents ordinary duplicate processing across workers. SMTP delivery itself cannot be made exactly-once if a provider accepts a message but the connection fails before confirmation.

## Elasticsearch and search

Email documents are indexed by email ID and include user ID, recipient, subject, body, schedule/send times, sender, and status. Search is authenticated and filtered by the current user. Newly scheduled emails are indexed after the PostgreSQL transaction; an Elasticsearch outage does not fail campaign creation. Worker transitions update the document. PostgreSQL remains authoritative if indexing is temporarily unavailable.

To rebuild the email index manually, start Elasticsearch and run from `backend/`:

```bash
npm run elasticsearch:rebuild
```

The command calls the existing `rebuildEmailIndex()` function and reconstructs the index from PostgreSQL.

## Assumptions, trade-offs, and known limitations

- A campaign uses one selected sender for all its recipients.
- One email address is scheduled once per campaign; duplicate addresses are deduplicated.
- Slack channel IDs are entered by the user; the Slack app must be invited to the channel.
- SMTP credentials are configured by an operator in environment settings, not managed through the UI.
- PostgreSQL/Redis and PostgreSQL/Elasticsearch are not distributed transactions. Queue recovery and index rebuild are the reconciliation mechanisms.
- The rate limiter counts dispatch permits, not confirmed successful deliveries.
- Worker recovery treats `PROCESSING` records older than ten minutes as stale; an unusually slow SMTP operation may overlap recovery.
- Local Compose disables Elasticsearch security and uses development-only database settings. Do not expose these defaults publicly.
- Test endpoints and Bull Board are mounted only when `NODE_ENV` is `development` or unset (the local default); they are disabled in production and other explicitly named environments.

## Demo checklist

1. Copy `.env.example` to `backend/.env`; enter Google, SMTP, and optional Slack credentials.
2. Start Docker dependencies and run Prisma generate/migrations.
3. Start backend API, worker, and frontend in separate terminals.
4. Sign in with Google and create or select a Sender matching SMTP configuration.
5. Create a campaign with text and/or CSV recipients; verify the unique recipient count.
6. Inspect scheduled/sent rows on the dashboard and search by recipient or subject.
7. Optionally connect Slack, invite the app to a channel, save its ID, and exercise an hourly-limit event.
8. For search recovery, run `npm run elasticsearch:rebuild` from the backend directory.
