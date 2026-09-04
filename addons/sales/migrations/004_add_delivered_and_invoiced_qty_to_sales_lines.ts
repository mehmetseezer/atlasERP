import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'sales_order_lines'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.float('qty_delivered').notNullable().defaultTo(0)
      table.float('qty_invoiced').notNullable().defaultTo(0)
      table.string('invoice_status', 30).notNullable().defaultTo('to_invoice') // 'to_invoice', 'invoiced', 'no'
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('qty_delivered')
      table.dropColumn('qty_invoiced')
      table.dropColumn('invoice_status')
    })
  }
}
