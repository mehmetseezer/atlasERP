import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * HR Gider Faturalaması için gerekli alanlar eklenir.
 * SQLite'da alterTable FK kısıtlamaları cross-addon sıralama sorunlarına yol açar.
 * Çözüm: addColumn kullanılır, FK referansları soft-ref olarak tutulur.
 */
export default class extends BaseSchema {
  protected tableName = 'hr_expenses'

  async up() {
    // SQLite ADD COLUMN destekler — tek tek ekliyoruz
    this.schema.table(this.tableName, (table) => {
      table.boolean('is_billable').defaultTo(false)
      table.integer('contact_id').unsigned().nullable() // soft-ref: contacts (no FK)
      table.integer('sales_order_id').unsigned().nullable() // soft-ref: sales_orders (no FK)
      table.boolean('is_invoiced').defaultTo(false)
    })
  }

  async down() {
    this.schema.table(this.tableName, (table) => {
      table.dropColumn('is_billable')
      table.dropColumn('contact_id')
      table.dropColumn('sales_order_id')
      table.dropColumn('is_invoiced')
    })
  }
}
