import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import db from '@adonisjs/lucid/services/db'

export default class DbCheckPg extends BaseCommand {
  static commandName = 'db:check:pg'
  static description =
    'Verify PostgreSQL connection profile, server version, and row-level SELECT ... FOR UPDATE locking'

  static options: CommandOptions = {
    startApp: true,
  }

  async run() {
    this.logger.info('Checking PostgreSQL connection profile (pg)...')

    try {
      const pgClient = db.connection('pg')
      const versionResult = await pgClient.rawQuery('SELECT version() AS version')
      const version = versionResult.rows?.[0]?.version ?? 'unknown'
      this.logger.success(`Connected to PostgreSQL: ${version}`)

      await pgClient.transaction(async (trx) => {
        await trx.rawQuery('SELECT 1 FOR UPDATE')
      })

      this.logger.success('PostgreSQL transactional row-locking verification passed.')
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.logger.error(`PostgreSQL check failed: ${message}`)
      this.logger.info(
        'Ensure the "pg" driver is installed (npm install pg) and PG_HOST, PG_PORT, PG_USER, PG_PASSWORD, PG_DB_NAME are configured.'
      )
      this.exitCode = 1
    }
  }
}
