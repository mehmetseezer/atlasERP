import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('stock_transfers', (table) => {
      table.increments('id').primary()
      table.string('reference', 50).notNullable().unique() // 'TRF-2026-0001'
      table
        .integer('source_location_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('stock_locations')
        .onDelete('RESTRICT')
      table
        .integer('dest_location_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('stock_locations')
        .onDelete('RESTRICT')
      table
        .integer('product_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('RESTRICT')
      table.float('quantity').notNullable().defaultTo(1)
      table.string('status', 30).notNullable().defaultTo('ready') // 'ready', 'done', 'cancelled'
      table.date('scheduled_date').notNullable()
      table.date('done_date').nullable()
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('stock_transfers')
  }
}
