# Deploying Tembo

Tembo runs as five containers from `docker-compose.yml`, behind the nginx that already serves the Intellisirn stack
on the same server. Development goes on meanwhile on your own machine, in watch mode, and reaches the server with
`git pull` and a rebuild.

## The addresses

| Address                     | What                                                                        | Container port on 127.0.0.1 |
| --------------------------- | --------------------------------------------------------------------------- | --------------------------- |
| `drive.intellisirn.com`     | the dashboard                                                               | 3100                        |
| `drive-api.intellisirn.com` | the API: the dashboard's live updates, and the address SDKs and the CLI use | 5101                        |
| `s3.intellisirn.com`        | the storage engine's S3 API, and the links for downloads and shared files   | 9100                        |

Settle them before people use it: S3 clients and SDKs keep `s3.` and `drive-api.` in their settings, and the
dashboard gives out links on them. They are set in `.env.docker` (`DRIVE_URL`, `DRIVE_API_URL`, `S3_PUBLIC_URL`).

S3 requests are addressed path-style (`https://s3.intellisirn.com/<bucket>/<key>`), so no wildcard certificate is
needed.

## First time on the server

1. **DNS.** Point A records for `drive`, `drive-api` and `s3` at the server (the one `auth.intellisirn.com` points
   at).

2. **The code.** Clone both repositories next to each other: the compose file builds the engine from `../tembo`.

   ```
   git clone <tembo repository> tembo
   git clone <tembo-ui repository> tembo-ui
   cd tembo-ui
   ```

3. **Settings.** `cp .env.docker.example .env.docker` and fill it in. Make every secret fresh with
   `openssl rand -hex 32` (`openssl rand -hex 24` for the database password) and keep a copy of `.env.docker`
   somewhere safe: `S3_SECRETS_KEY` and `TEMBO_ENCRYPTION_KEY` cannot be replaced without losing what they
   encrypt. Decide on `TEMBO_ENCRYPTION_KEY` before the first upload. The four `INTELLISIRN_*` values come from
   your Intellisirn project (`npx @intellisirn/cli env pull`).

4. **Start it.**

   ```
   docker compose --env-file .env.docker up -d --build
   docker compose --env-file .env.docker ps
   ```

   The first build takes a while: the engine is a release build with link-time optimisation. It needs about 2 GB
   of memory per build job; `CARGO_BUILD_JOBS` (a build argument, 2 by default) sets how many. Later builds reuse
   the compiled dependencies unless `Cargo.lock` changed.

5. **nginx.** Copy `deploy/nginx/drive.intellisirn.com.conf` to `/etc/nginx/sites-available/`, link it into
   `sites-enabled/`, and check and reload:

   ```
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d drive.intellisirn.com -d drive-api.intellisirn.com -d s3.intellisirn.com
   ```

   certbot adds the HTTPS blocks and the redirect from HTTP. The config has been checked with `nginx -t`
   together with the Intellisirn one.

   **Video streams are cached by nginx** (`location /_stream/` and the `proxy_cache_path` line above the first
   `server`): every viewer given a video in the same hour gets the same addresses, so nginx keeps one copy of each
   segment, for as long as the engine says (never past the address's token), up to 20 GB. To add it to a server
   set up before it, don't copy the file over the one certbot changed (its HTTPS blocks would go): copy the
   `proxy_cache_path` line to the top of `/etc/nginx/sites-available/drive.intellisirn.com.conf`, and the whole
   `location /_stream/ { … }` block into every `server` block for `s3.intellisirn.com` (the HTTPS one certbot added,
   and the HTTP one), above `location /`. nginx makes the cache's own folder but not the ones above it, so make
   those first: `sudo mkdir -p /var/cache/nginx`. Then `sudo nginx -t && sudo systemctl reload nginx`, and check it:

   ```
   # Any stream address from the dashboard's video viewer (the network tab, a .m4s file): twice
   curl -s -o /dev/null -D - "https://s3.intellisirn.com/_stream/…/seg_00001.m4s" | grep -i x-cache-status
   # X-Cache-Status: MISS the first time, HIT after
   ```

   A CDN in front of `s3.intellisirn.com` works the same way: cache `/_stream/*`, following the origin's
   `Cache-Control`, and nothing else on that host.

6. **Email links.** In the Intellisirn console, under the project's Policies, set **Your app's address** to
   `https://drive.intellisirn.com`. Signing in works without it: the dashboard signs people in through its own
   server, with the project's API key. This setting decides where the links in emails open (verify, reset password,
   magic link) and which site passkeys work on. Without it, they open Intellisirn's address. Leave **Network
   access → Allowed addresses** alone: that is a list of IP addresses, and anything in it refuses every other IP.

   **Deleted accounts.** Also in the console, under Webhooks, add
   `https://drive-api.intellisirn.com/webhooks/intellisirn` for the `ACCOUNT_DELETED` event, put the secret it
   shows in `INTELLISIRN_WEBHOOK_SECRET` in `.env.docker`, and run `docker compose up -d server`. When somebody
   deletes their account, their buckets, files, backups and keys here are deleted too. Without it they stay.

   **Admins.** You (the developer who owns the Intellisirn project) are a super admin when you sign in with your
   verified developer email, and super admins see the Server page and KMS keys. `TEMBO_ADMIN_EMAILS` adds more.

7. **Check.** Sign in on `https://drive.intellisirn.com`, upload a file, open it, and download it (that link is
   on `s3.`). The browser console should show no CORS or mixed-content errors, and the Server page should show
   live numbers (the live updates are on `drive-api.`).

## Updating

```
cd tembo && git pull && cd ../tembo-ui && git pull
docker compose --env-file .env.docker up -d --build
```

The tables are brought in line with the Prisma schema by the `migrate` container before the API starts. It uses
`prisma db push`, as development does (the schema has no migration files), so a change that would drop a column
with data in it stops there with an error instead of going ahead. Back up first.

## Developing while it is live

On your own machine, the same containers run from source and pick up your changes as you save:

```
docker compose -f docker-compose.yml -f docker-compose.watch.yml --env-file .env.docker up -d --build
docker compose -f docker-compose.yml -f docker-compose.watch.yml --env-file .env.docker watch
```

The dashboard reloads in the browser, the API restarts in about a second, and a change to the engine
(`../tembo/crates`) rebuilds it as a dev build. When it works, commit, push, and update the server as above.

For local use, leave `DRIVE_URL`, `DRIVE_API_URL` and `S3_PUBLIC_URL` empty in your own `.env.docker`, and it is
on http://localhost:3100. Sign-in has to allow that address too.

## Backups

- The volumes `tembo_db` (accounts, buckets, keys) and `tembo_objects` (the files). Thumbnails and Redis can be
  made again.
- `.env.docker`, separately from the volumes.

## Notes

- **io_uring.** Docker's default seccomp profile blocks it, so the engine uses ordinary reads and writes (the
  Server page says so). `docker-compose.yml` has a commented `security_opt` line that allows it by switching off
  the system-call filter for the engine.
- **BuildKit is not needed.** The Dockerfiles also build with Docker's classic builder.
