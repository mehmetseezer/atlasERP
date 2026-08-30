import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('purchase_orders', (table) => {
      table.string('matching_status', 30).defaultTo('matched')
    })

    this.schema.alterTable('purchase_order_lines', (table) => {
      table.decimal('qty_received', 12, 2).defaultTo(0)
      table.decimal('qty_billed', 12, 2).defaultTo(0)
    })
  }

  async down() {
    this.schema.alterTable('purchase_order_lines', (table) => {
      table.dropColumn('qty_received')
      table.dropColumn('qty_billed')
    })

    this.schema.alterTable('purchase_orders', (table) => {
      table.dropColumn('matching_status')
    })
  }
}
