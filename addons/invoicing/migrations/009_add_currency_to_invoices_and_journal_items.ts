import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('invoices', (table) => {
      table.integer('currency_id').unsigned().references('id').inTable('res_currencies').nullable()
      table.decimal('currency_rate', 16, 6).nullable().defaultTo(1.0)
      table.decimal('amount_total_currency', 14, 2).nullable()
    })

    this.schema.alterTable('account_journal_items', (table) => {
      table.integer('currency_id').unsigned().references('id').inTable('res_currencies').nullable()
      table.decimal('amount_currency', 14, 2).nullable()
    })
  }

  async down() {
    this.schema.alterTable('account_journal_items', (table) => {
      table.dropColumn('currency_id')
      table.dropColumn('amount_currency')
    })

    this.schema.alterTable('invoices', (table) => {
      table.dropColumn('currency_id')
      table.dropColumn('currency_rate')
      table.dropColumn('amount_total_currency')
    })
  }
}
