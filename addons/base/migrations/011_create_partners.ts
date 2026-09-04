import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'partners'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table.string('name', 150).notNullable()
      table.boolean('is_company').notNullable().defaultTo(false) // true = Company (Tüzel Kişi), false = Person (Gerçek Kişi)
      table
        .integer('parent_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable(this.tableName)
        .onDelete('SET NULL')
      table.string('type', 20).notNullable().defaultTo('contact') // 'contact', 'invoice', 'delivery', 'other'
      table.string('email', 254).nullable()
      table.string('phone', 50).nullable()
      table.string('website', 150).nullable()
      table.string('vat', 50).nullable() // Vergi No / TC Kimlik No
      table.boolean('is_customer').notNullable().defaultTo(true)
      table.boolean('is_supplier').notNullable().defaultTo(false)
      table.boolean('use_credit_limit').notNullable().defaultTo(false)
      table.decimal('credit_limit', 14, 2).notNullable().defaultTo(0)
      table
        .integer('company_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('companies')
        .onDelete('CASCADE')
      table.boolean('is_active').notNullable().defaultTo(true)
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists(this.tableName)
  }
}
