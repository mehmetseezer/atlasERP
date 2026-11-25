import app from '@adonisjs/core/services/app'
import { defineConfig } from '@adonisjs/lucid'
import fs from 'node:fs'
import path from 'node:path'

/**
 * Dynamically discover migration paths from all addon directories.
 * Each addon with a `migrations/` directory gets its path registered.
 */
function discoverAddonMigrationPaths(): string[] {
  const addonsRoot = app.makePath('addons')
  const paths: string[] = []

  try {
    const entries = fs.readdirSync(addonsRoot, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const migDir = path.join(addonsRoot, entry.name, 'migrations')
      if (fs.existsSync(migDir)) {
        paths.push(`addons/${entry.name}/migrations`)
      }
    }
  } catch {
    // addons directory might not exist yet
  }

  return paths
}

const dbConfig = defineConfig({
  /**
   * Default connection used for all queries (supports 'sqlite' or 'pg').
   */
  connection: (process.env.DB_CONNECTION as 'sqlite' | 'pg') || 'sqlite',

  /**
   * Pretty-print SQL debug output in development logs.
   */
  prettyPrintDebugQueries: true,

  connections: {
    /**
     * SQLite connection (default for local development and tests).
     */
    sqlite: {
      client: 'better-sqlite3',
      connection: {
        filename: app.tmpPath('db.sqlite3'),
      },
      useNullAsDefault: true,
      migrations: {
        naturalSort: true,
        paths: [
          'database/migrations',
          ...discoverAddonMigrationPaths(),
          'database/post_migrations',
        ],
      },
      debug: app.inDev,
    },

    /**
     * PostgreSQL connection profile for production enterprise deployments.
     */
    pg: {
      client: 'pg',
      connection: {
        host: process.env.PG_HOST || '127.0.0.1',
        port: Number(process.env.PG_PORT || 5432),
        user: process.env.PG_USER || 'postgres',
        password: process.env.PG_PASSWORD || '',
        database: process.env.PG_DB_NAME || 'atlas_erp',
      },
      migrations: {
        naturalSort: true,
        paths: [
          'database/migrations',
          ...discoverAddonMigrationPaths(),
          'database/post_migrations',
        ],
      },
      debug: app.inDev,
    },
  },
})

export default dbConfig
