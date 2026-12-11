import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import path from 'path'
import { buildConfig } from 'payload'
import { fileURLToPath } from 'url'

import { Users } from './collections/Users'
import { ManPage } from './globals/ManPage'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname),
    },
  },
  collections: [Users],
  globals: [ManPage],
  editor: lexicalEditor(),
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  // a local file in development (DATABASE_URL=file:./ryanlau.db). in production, the
  // Turso database connected through the Vercel marketplace, which sets TURSO_* itself
  db: sqliteAdapter({
    client: {
      url: process.env.TURSO_DATABASE_URL || process.env.DATABASE_URL || '',
      authToken: process.env.TURSO_AUTH_TOKEN || process.env.DATABASE_AUTH_TOKEN,
    },
  }),
  plugins: [],
})
