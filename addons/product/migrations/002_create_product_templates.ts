import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'product_templates'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table.string('name').notNullable()
      table.string('internal_ref')
      table.text('description')
      table.decimal('price', 12, 2).defaultTo(0)
      table.decimal('cost', 12, 2).defaultTo(0)
      table.integer('category_id').unsigned().references('id').inTable('product_categories').onDelete('SET NULL')
      table.string('status').defaultTo('draft').notNullable()
      table.string('barcode')
      table.timestamps(true, true)
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
