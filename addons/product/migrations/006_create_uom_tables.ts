import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('uom_categories', (table) => {
      table.increments('id').primary()
      table.string('name', 100).notNullable().unique()
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    this.schema.createTable('uom_uoms', (table) => {
      table.increments('id').primary()
      table
        .integer('category_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('uom_categories')
        .onDelete('CASCADE')
      table.string('name', 100).notNullable()
      table.string('uom_type', 30).notNullable().defaultTo('reference') // 'reference', 'bigger', 'smaller'
      table.decimal('factor', 12, 4).notNullable().defaultTo(1.0)
      table.decimal('rounding', 8, 4).notNullable().defaultTo(0.01)
      table.boolean('active').notNullable().defaultTo(true)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('uom_uoms')
    this.schema.dropTableIfExists('uom_categories')
  }
}
