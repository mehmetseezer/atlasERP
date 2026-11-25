import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'stock_locations'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table.string('name').notNullable()
      table.string('code').notNullable()
      table.string('type').defaultTo('internal').notNullable()
      table
        .integer('parent_id')
        .unsigned()
        .references('id')
        .inTable('stock_locations')
        .onDelete('SET NULL')
      table.boolean('active').defaultTo(true)
      table.timestamps(true, true)
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
