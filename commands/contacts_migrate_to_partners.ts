import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import partnerSyncService from '../addons/contacts/services/partner_sync_service.ts'

export default class ContactsMigrateToPartners extends BaseCommand {
  static commandName = 'contacts:migrate-to-partners'
  static description =
    'Idempotently sync and migrate legacy contacts records into the unified partners table'

  static options: CommandOptions = {
    startApp: true,
  }

  async run() {
    this.logger.info('Starting Contact -> Partner unification sync...')

    const summary = await partnerSyncService.migrateAllContacts()

    this.logger.success(
      `Contact -> Partner sync complete: ${summary.total} processed (${summary.created} created, ${summary.updated} updated).`
    )
  }
}
