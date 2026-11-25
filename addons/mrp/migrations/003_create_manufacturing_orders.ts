import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'manufacturing_orders'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table.string('ref', 50).notNullable().unique() // MO-2026-0001
      table.integer('bom_id').nullable().references('id').inTable('boms').onDelete('SET NULL')
      table
        .integer('product_id')
        .notNullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('RESTRICT')
      table.integer('product_qty').notNullable().defaultTo(1)
      table.string('order_date', 20).notNullable()
      table.string('status', 20).notNullable().defaultTo('draft') // draft | confirmed | done | cancelled
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
