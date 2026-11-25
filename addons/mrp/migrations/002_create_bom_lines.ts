import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'bom_lines'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table.integer('bom_id').notNullable().references('id').inTable('boms').onDelete('CASCADE')
      table
        .integer('product_id')
        .notNullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('RESTRICT')
      table.string('product_name', 255).notNullable()
      table.decimal('qty', 10, 2).notNullable().defaultTo(1)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
