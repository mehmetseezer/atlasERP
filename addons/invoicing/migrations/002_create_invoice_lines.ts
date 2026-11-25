import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'invoice_lines'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table
        .integer('invoice_id')
        .notNullable()
        .references('id')
        .inTable('invoices')
        .onDelete('CASCADE')
      table
        .integer('product_id')
        .nullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('RESTRICT')
      table.string('product_name', 255).notNullable()
      table.integer('qty').notNullable().defaultTo(1)
      table.decimal('unit_price', 12, 2).notNullable().defaultTo(0)
      table.integer('tax_rate').notNullable().defaultTo(20) // %20, %10, %1, %0
      table.decimal('tax_amount', 12, 2).notNullable().defaultTo(0)
      table.decimal('subtotal', 12, 2).notNullable().defaultTo(0)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
