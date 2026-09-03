import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'invoice_payments'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.integer('currency_id').unsigned().references('id').inTable('res_currencies').nullable()
      table.decimal('currency_rate', 16, 6).nullable().defaultTo(1.0)
      table.decimal('amount_currency', 14, 2).nullable()
      table.decimal('fx_amount', 14, 2).nullable().defaultTo(0.0)
      table.integer('journal_entry_id').unsigned().references('id').inTable('account_journal_entries').nullable().onDelete('SET NULL')
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('currency_id')
      table.dropColumn('currency_rate')
      table.dropColumn('amount_currency')
      table.dropColumn('fx_amount')
      table.dropColumn('journal_entry_id')
    })
  }
}
