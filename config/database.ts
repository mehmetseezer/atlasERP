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
   * Default connection used for all queries.
   */
  connection: 'sqlite',

  /**
   * Pretty-print SQL debug output in development logs.
   */
  prettyPrintDebugQueries: true,

  connections: {
    /**
     * SQLite connection (default).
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
        ],
      },
      /**
       * Emit SQL queries to the logger in development.
       */
      debug: app.inDev,
    },
  },
})

export default dbConfig
