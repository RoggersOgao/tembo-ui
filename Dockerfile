# The Tembo dashboard and its API, from one Dockerfile:
#
#   docker build --target server -t tembo-server .     # apps/server: the API on 5001
#   docker build --target web    -t tembo-web    .     # apps/tembo-ui: the dashboard on 3000
#
# Settings are environment variables at run time (apps/server/.env.example and apps/tembo-ui/.env.example list
# them); no .env file goes into an image. One exception: TEMBO_API_URL, where the dashboard reaches the API, is
# also read while the dashboard is built (next.config.ts turns it into rewrites), so pass it as a build argument.
#
# The database tables are made by a separate step, not when the server starts:
#   docker run --rm --env DATABASE_URL=... tembo-server sh -c "cd /app && pnpm --filter @repo/database db:push"
# docker-compose.yml does that for you.
#
# Each image is built in a stage of its own and only what runs is copied out: pnpm's store of every package the
# repository uses (several gigabytes) stays behind.

# Generating the Prisma client reads no database, but its config asks for an address. Only the build stages see it.
ARG DATABASE_URL=postgresql://build@localhost/build

FROM node:22-bookworm-slim AS node
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable \
 && apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# Packages first, from the lockfile alone, so a code change does not download them all again
FROM node AS fetched
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
# Fixes to installed packages, applied as they are installed (package.json, pnpm.patchedDependencies)
COPY patches ./patches
RUN pnpm fetch

# ── The API ───────────────────────────────────────────────────────────────────────────────────────────────
FROM fetched AS server-build
ARG DATABASE_URL
COPY . .
# Only the API and the workspace packages it uses
RUN pnpm install --offline --frozen-lockfile --filter "server..." \
 && pnpm --filter @repo/database generate \
 && pnpm --filter "server^..." run build \
 && rm -rf apps/tembo-ui packages/ui

FROM node AS server
ENV NODE_ENV=production PORT=5001
# What draws the folders' and files' previews (services/storage/thumbnails.ts): ffmpeg for images, videos and text,
# pdftoppm for PDFs, and the text's font. Office documents also need LibreOffice, which is large: build with
# --build-arg OFFICE_PREVIEWS=1 to add it; without it they show their drawing instead.
ARG OFFICE_PREVIEWS=0
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg poppler-utils fonts-dejavu-core \
 && if [ "$OFFICE_PREVIEWS" = "1" ]; then apt-get install -y --no-install-recommends libreoffice-writer-nogui libreoffice-calc-nogui libreoffice-impress-nogui; fi \
 && rm -rf /var/lib/apt/lists/*
COPY --from=server-build --chown=node:node /app /app
# Logs, and thumbnails (a volume in docker-compose.yml, which takes this folder's owner when it is first made)
RUN mkdir -p apps/server/logs apps/server/thumbnails && chown node:node apps/server/logs apps/server/thumbnails
USER node
WORKDIR /app/apps/server
EXPOSE 5001
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5001)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# From source with tsx, as the database package ships TypeScript
CMD ["./node_modules/.bin/tsx", "src/index.ts"]

# ── The dashboard ─────────────────────────────────────────────────────────────────────────────────────────
FROM fetched AS web-build
ARG DATABASE_URL
ARG TEMBO_API_URL=http://server:5001
ENV TEMBO_API_URL=${TEMBO_API_URL} NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT=standalone
COPY . .
# The web image copies public/ below. Git keeps no empty folders, so a fresh checkout may not have it.
RUN mkdir -p apps/tembo-ui/public
RUN pnpm install --offline --frozen-lockfile --filter "tembo-ui..."
# Sign-in (lib/auth.ts) checks its settings as the build loads each route. They are read again when the server
# starts, so placeholders do here: the real ones come from the environment at run time.
RUN NODE_OPTIONS=--max-old-space-size=4096 \
    INTELLISIRN_AUTH_URL=http://auth.invalid INTELLISIRN_CONFIG_URL=http://config.invalid \
    INTELLISIRN_PROJECT_ID=build INTELLISIRN_API_KEY=build \
    pnpm --filter "tembo-ui..." run build

FROM node:22-bookworm-slim AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
# The standalone server, with the files it serves as they are
COPY --from=web-build --chown=node:node /app/apps/tembo-ui/.next/standalone ./
COPY --from=web-build --chown=node:node /app/apps/tembo-ui/.next/static ./apps/tembo-ui/.next/static
COPY --from=web-build --chown=node:node /app/apps/tembo-ui/public ./apps/tembo-ui/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/signin').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/tembo-ui/server.js"]
