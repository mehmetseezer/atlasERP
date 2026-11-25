import { BaseSchema } from '@adonisjs/lucid/schema'

const COMPANY_SCOPED_TABLES = [
  'invoices',
  'account_journal_entries',
  'purchase_orders',
  'manufacturing_orders',
  'hr_employees',
  'pos_orders',
  'projects',
  'helpdesk_tickets',
  'contacts',
] as const

const SOFT_DELETE_TABLES = ['partners', 'product_templates', 'users'] as const

/**
 * Post-Addon Migration 001: Add multi-company isolation columns (company_id) and soft delete (deleted_at).
 * Runs after all addon migrations so every target table is guaranteed to exist on fresh databases.
 * Backward-compatible & idempotent for SQLite and PostgreSQL.
 */
export default class extends BaseSchema {
  async up() {
    for (const tableName of COMPANY_SCOPED_TABLES) {
      const exists = await this.schema.hasTable(tableName)
      if (!exists) continue

      const hasCompanyId = await this.schema.hasColumn(tableName, 'company_id')
      if (!hasCompanyId) {
        this.schema.alterTable(tableName, (table) => {
          table.integer('company_id').unsigned().nullable().index()
        })
      }
    }

    for (const tableName of SOFT_DELETE_TABLES) {
      const exists = await this.schema.hasTable(tableName)
      if (!exists) continue

      const hasDeletedAt = await this.schema.hasColumn(tableName, 'deleted_at')
      if (!hasDeletedAt) {
        this.schema.alterTable(tableName, (table) => {
          table.timestamp('deleted_at').nullable().index()
        })
      }
    }
  }

  async down() {
    for (const tableName of SOFT_DELETE_TABLES) {
      const exists = await this.schema.hasTable(tableName)
      if (!exists) continue
      const hasDeletedAt = await this.schema.hasColumn(tableName, 'deleted_at')
      if (hasDeletedAt) {
        this.schema.alterTable(tableName, (table) => {
          table.dropColumn('deleted_at')
        })
      }
    }

    for (const tableName of COMPANY_SCOPED_TABLES) {
      const exists = await this.schema.hasTable(tableName)
      if (!exists) continue
      const hasCompanyId = await this.schema.hasColumn(tableName, 'company_id')
      if (hasCompanyId) {
        this.schema.alterTable(tableName, (table) => {
          table.dropColumn('company_id')
        })
      }
    }
  }
}
