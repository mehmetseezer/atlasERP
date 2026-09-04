import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Fatura ve yevmiye kalemleri için çok para birimi desteği eklenir.
 *
 * SQLite'da alterTable + FK → tablo yeniden oluşturma → cross-addon FK zinciri sorunlarına yol açar.
 * Çözüm: schema.table() (ADD COLUMN) ile sütunlar eklenir, FK referansları soft-ref olarak tutulur.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.table('invoices', (table) => {
      table.integer('currency_id').unsigned().nullable() // soft-ref: res_currencies
      table.decimal('currency_rate', 16, 6).nullable().defaultTo(1.0)
      table.decimal('amount_total_currency', 14, 2).nullable()
    })

    this.schema.table('account_journal_items', (table) => {
      table.integer('currency_id').unsigned().nullable() // soft-ref: res_currencies
      table.decimal('amount_currency', 14, 2).nullable()
    })
  }

  async down() {
    this.schema.table('account_journal_items', (table) => {
      table.dropColumn('currency_id')
      table.dropColumn('amount_currency')
    })

    this.schema.table('invoices', (table) => {
      table.dropColumn('currency_id')
      table.dropColumn('currency_rate')
      table.dropColumn('amount_total_currency')
    })
  }
}
