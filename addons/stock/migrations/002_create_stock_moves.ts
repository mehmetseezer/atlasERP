import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'stock_moves'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table.string('reference').notNullable()
      table.integer('product_id').unsigned().notNullable()
      table.string('product_name').notNullable()
      table.integer('source_location_id').unsigned().references('id').inTable('stock_locations')
      table
        .integer('destination_location_id')
        .unsigned()
        .references('id')
        .inTable('stock_locations')
      table.decimal('quantity', 12, 2).defaultTo(0).notNullable()
      table.string('status').defaultTo('draft').notNullable()
      table.dateTime('scheduled_date')
      table.dateTime('done_date')
      table.timestamps(true, true)
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
