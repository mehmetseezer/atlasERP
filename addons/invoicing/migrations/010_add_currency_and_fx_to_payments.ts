import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Ödeme kayıtlarına çok para birimi ve kur farkı alanları eklenir.
 * SQLite ADD COLUMN destekler — alterTable yerine schema.table() kullanılır.
 * FK referansları soft-ref olarak tutulur.
 */
export default class extends BaseSchema {
  protected tableName = 'invoice_payments'

  async up() {
    this.schema.table(this.tableName, (table) => {
      table.integer('currency_id').unsigned().nullable() // soft-ref: res_currencies
      table.decimal('currency_rate', 16, 6).nullable().defaultTo(1.0)
      table.decimal('amount_currency', 14, 2).nullable()
      table.decimal('fx_amount', 14, 2).nullable().defaultTo(0.0)
      table.integer('journal_entry_id').unsigned().nullable() // soft-ref: account_journal_entries
    })
  }

  async down() {
    this.schema.table(this.tableName, (table) => {
      table.dropColumn('currency_id')
      table.dropColumn('currency_rate')
      table.dropColumn('amount_currency')
      table.dropColumn('fx_amount')
      table.dropColumn('journal_entry_id')
    })
  }
}
