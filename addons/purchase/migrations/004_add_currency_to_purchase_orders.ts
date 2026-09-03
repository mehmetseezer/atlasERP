import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'purchase_orders'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.integer('currency_id').unsigned().references('id').inTable('res_currencies').nullable()
      table.decimal('currency_rate', 16, 6).nullable().defaultTo(1.0)
      table.decimal('amount_total_currency', 14, 2).nullable()
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('currency_id')
      table.dropColumn('currency_rate')
      table.dropColumn('amount_total_currency')
    })
  }
}
