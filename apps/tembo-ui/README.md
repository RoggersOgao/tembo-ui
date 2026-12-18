# Tembo dashboard

Buckets, files, share links, access keys and activity for [Tembo](../../../tembo), the storage engine.

```
browser → this app (:3000) → apps/server (:5001) → Tembo engine (:9000)
```

The browser only talks to this app. `app/api/tembo` adds the session to each request and passes it on to the API.

## Run it

From the root of the repository, in this order:

```sh
docker compose -f docker-compose.dev.yml up -d   # Postgres (5433) and Redis (6380)
pnpm install
pnpm --filter @repo/database exec prisma db push # the first time, to make the tables
(cd ../tembo && make run)                        # the engine, in its own terminal
pnpm dev                                         # the API and this app
```

Copy `.env.example` to `.env.local` here, and `apps/server/.env.example` to `apps/server/.env`. Both must name the
same Intellisirn project.

## S3 keys for developers

An access key also works with any S3 client, straight against the engine. Turn it on with two settings in
`apps/server/.env` and two in the engine's `.env`, then restart both:

```sh
# apps/server/.env                                 # tembo/.env
TEMBO_CONTROL_TOKEN=<openssl rand -hex 32>         TEMBO_CONTROL_TOKEN=<the same>
S3_SECRETS_KEY=<openssl rand -hex 32>              TEMBO_CONTROL_URL=http://localhost:5001/internal/s3
```

`S3_SECRETS_KEY` encrypts the secrets in the database: keep it, or every S3 key stops working. On a server, set
`TEMBO_S3_PUBLIC_ENDPOINT` to the engine's public address, and do not let the proxy pass `/internal` on.

The Developers page explains it to whoever uses the dashboard. Its code is in `lib/docs/examples.ts`: run an example
before changing it.

## Where things are

- `components/` by subject: `buckets`, `objects`, `uploads`, `account`, `overview`; `data-table` is shared by all tables
- `hooks/` React Query: reading, changing, and live updates over the socket
- `stores/` Zustand: the upload queue and the sidebar
- `lib/api/` every call to the API

`pnpm typecheck`, `pnpm lint` and `pnpm build` check it.
