import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Satın alma siparişlerine çok para birimi alanları eklenir.
 * SQLite ADD COLUMN destekler — alterTable yerine schema.table() kullanılır.
 * FK referansı soft-ref olarak tutulur.
 */
export default class extends BaseSchema {
  protected tableName = 'purchase_orders'

  async up() {
    this.schema.table(this.tableName, (table) => {
      table.integer('currency_id').unsigned().nullable() // soft-ref: res_currencies
      table.decimal('currency_rate', 16, 6).nullable().defaultTo(1.0)
      table.decimal('amount_total_currency', 14, 2).nullable()
    })
  }

  async down() {
    this.schema.table(this.tableName, (table) => {
      table.dropColumn('currency_id')
      table.dropColumn('currency_rate')
      table.dropColumn('amount_total_currency')
    })
  }
}
