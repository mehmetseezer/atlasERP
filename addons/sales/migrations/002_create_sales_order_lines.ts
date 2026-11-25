import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'sales_order_lines'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      table
        .integer('sales_order_id')
        .unsigned()
        .references('id')
        .inTable('sales_orders')
        .onDelete('CASCADE')
      table
        .integer('product_id')
        .unsigned()
        .references('id')
        .inTable('product_templates')
        .onDelete('RESTRICT')
      table.string('product_name').notNullable()
      table.integer('qty').notNullable().defaultTo(1)
      table.decimal('unit_price', 12, 2).notNullable().defaultTo(0)
      table.decimal('subtotal', 12, 2).notNullable().defaultTo(0)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
