import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'contacts'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      table.string('name').notNullable()
      table.string('company').nullable()
      table.enum('type', ['individual', 'company']).defaultTo('individual')
      table.string('email').nullable()
      table.string('phone').nullable()
      table.string('city').nullable()
      table.text('address').nullable()
      table.string('website').nullable()
      table.string('tax_id').nullable()
      table.string('tags').nullable() // Comma-separated or JSON
      table.text('notes').nullable()
      table.boolean('is_customer').defaultTo(true)
      table.boolean('is_supplier').defaultTo(false)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
