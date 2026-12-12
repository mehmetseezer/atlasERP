import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Deterministic backfill of legacy helpdesk_tickets.company_id from linked Contact.company_id
    // Ambiguous historical records (no contact company_id in a multi-company DB) are intentionally
    // left NULL rather than silently assigned to company 1.
    this.defer(async (db) => {
      const hasTickets = await db.schema.hasTable('helpdesk_tickets')
      const hasContacts = await db.schema.hasTable('contacts')
      if (!hasTickets) return

      if (hasContacts) {
        await db.rawQuery(`
          UPDATE helpdesk_tickets
          SET company_id = (
            SELECT c.company_id FROM contacts c WHERE c.id = helpdesk_tickets.customer_id
          )
          WHERE company_id IS NULL
            AND customer_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM contacts c
              WHERE c.id = helpdesk_tickets.customer_id AND c.company_id IS NOT NULL
            )
        `)
      }

      // Single-company unambiguous tenant backfill only
      const hasCompanies = await db.schema.hasTable('companies')
      if (hasCompanies) {
        const companies = await db.from('companies').select('id')
        if (companies.length === 1) {
          await db
            .from('helpdesk_tickets')
            .whereNull('company_id')
            .update({ company_id: companies[0].id })
        }
      }
    })

    // 2. Composite performance & isolation indexes
    this.schema.alterTable('helpdesk_tickets', (table) => {
      table.index(['company_id', 'lifecycle_status'], 'idx_helpdesk_tickets_company_lifecycle')
      table.index(['company_id', 'work_item_type'], 'idx_helpdesk_tickets_company_type')
    })

    this.schema.alterTable('csm_messages', (table) => {
      table.index(['work_item_id', 'company_id', 'visibility'], 'idx_csm_messages_item_company_vis')
    })

    this.schema.alterTable('csm_case_tasks', (table) => {
      table.index(['work_item_id', 'company_id', 'status'], 'idx_csm_tasks_item_company_status')
    })

    this.schema.alterTable('csm_followers', (table) => {
      table.index(['work_item_id', 'company_id'], 'idx_csm_followers_item_company')
    })
  }

  async down() {
    this.schema.alterTable('csm_followers', (table) => {
      table.dropIndex(['work_item_id', 'company_id'], 'idx_csm_followers_item_company')
    })
    this.schema.alterTable('csm_case_tasks', (table) => {
      table.dropIndex(['work_item_id', 'company_id', 'status'], 'idx_csm_tasks_item_company_status')
    })
    this.schema.alterTable('csm_messages', (table) => {
      table.dropIndex(
        ['work_item_id', 'company_id', 'visibility'],
        'idx_csm_messages_item_company_vis'
      )
    })
    this.schema.alterTable('helpdesk_tickets', (table) => {
      table.dropIndex(['company_id', 'work_item_type'], 'idx_helpdesk_tickets_company_type')
      table.dropIndex(['company_id', 'lifecycle_status'], 'idx_helpdesk_tickets_company_lifecycle')
    })
  }
}
