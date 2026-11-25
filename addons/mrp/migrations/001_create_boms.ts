import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'boms'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table.string('code', 50).notNullable().unique() // BOM-001
      table
        .integer('product_id')
        .notNullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('CASCADE')
      table.integer('product_qty').notNullable().defaultTo(1) // Reçetenin baz miktarı
      table.string('name', 255).notNullable()
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
