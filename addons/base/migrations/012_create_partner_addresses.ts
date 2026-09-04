import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'partner_addresses'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table
        .integer('partner_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('partners')
        .onDelete('CASCADE')
      table.string('type', 20).notNullable().defaultTo('invoice') // 'invoice', 'delivery', 'contact', 'other'
      table.string('title', 100).nullable() // 'Merkez Ofis', 'Fabrika Depo', 'Şube 1'
      table.string('address_line_1', 255).notNullable()
      table.string('address_line_2', 255).nullable()
      table.string('city', 100).nullable()
      table.string('district', 100).nullable()
      table.string('postal_code', 20).nullable()
      table
        .integer('country_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('countries')
        .onDelete('SET NULL')
      table.boolean('is_default').notNullable().defaultTo(false)
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists(this.tableName)
  }
}
