import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Satış Siparişlerine ödeme koşulları (payment_term_id) sütunu eklenir.
 * Bu migration, invoicing/004_create_payment_terms.ts'den sonra çalışır.
 * SQLite ADD COLUMN destekler — FK referansı olmadan soft-ref olarak tutulur.
 */
export default class extends BaseSchema {
  protected tableName = 'sales_orders'

  async up() {
    this.schema.table(this.tableName, (table) => {
      table.integer('payment_term_id').unsigned().nullable() // soft-ref: payment_terms
    })
  }

  async down() {
    this.schema.table(this.tableName, (table) => {
      table.dropColumn('payment_term_id')
    })
  }
}
