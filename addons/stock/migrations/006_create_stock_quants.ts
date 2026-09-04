import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'stock_quants'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table
        .integer('product_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('CASCADE')
      table
        .integer('location_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('stock_locations')
        .onDelete('CASCADE')
      table
        .integer('lot_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('stock_lots')
        .onDelete('SET NULL')
      table.float('quantity').notNullable().defaultTo(0)
      table.float('reserved_quantity').notNullable().defaultTo(0)
      table.timestamp('in_date').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.unique(['product_id', 'location_id', 'lot_id'])
    })
  }

  async down() {
    this.schema.dropTableIfExists(this.tableName)
  }
}
