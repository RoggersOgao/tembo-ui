import { config } from 'dotenv'
import { defineConfig, env } from 'prisma/config'

// An .env here wins; without one, the database is the server's
config({ path: [new URL('.env', import.meta.url).pathname, new URL('../../apps/server/.env', import.meta.url).pathname], quiet: true })

export default defineConfig({
    schema: 'prisma/schema.prisma',
    migrations: {
        path: 'prisma/migrations',
        seed: 'tsx prisma/seeds/index.ts',
    },
    datasource: {
        url: env('DATABASE_URL'),
    },
})