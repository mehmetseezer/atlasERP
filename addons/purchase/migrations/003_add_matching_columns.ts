import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Satın alma siparişlerine 3-way matching kolonları eklenir.
 * SQLite ADD COLUMN destekler — alterTable yerine schema.table() kullanılır.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.table('purchase_orders', (table) => {
      table.string('matching_status', 30).defaultTo('matched')
    })

    this.schema.table('purchase_order_lines', (table) => {
      table.decimal('qty_received', 12, 2).defaultTo(0)
      table.decimal('qty_billed', 12, 2).defaultTo(0)
    })
  }

  async down() {
    this.schema.table('purchase_order_lines', (table) => {
      table.dropColumn('qty_received')
      table.dropColumn('qty_billed')
    })

    this.schema.table('purchase_orders', (table) => {
      table.dropColumn('matching_status')
    })
  }
}
