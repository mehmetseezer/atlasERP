import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'hr_expenses'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.boolean('is_billable').defaultTo(false)
      table
        .integer('contact_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('contacts')
        .onDelete('SET NULL')
      table
        .integer('sales_order_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('sales_orders')
        .onDelete('SET NULL')
      table.boolean('is_invoiced').defaultTo(false)
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('is_billable')
      table.dropColumn('contact_id')
      table.dropColumn('sales_order_id')
      table.dropColumn('is_invoiced')
    })
  }
}
