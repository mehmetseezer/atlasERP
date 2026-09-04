import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'sequences'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table.string('code', 100).notNullable() // 'sales.order', 'purchase.order', 'account.invoice', 'stock.picking'
      table.string('name', 150).notNullable()
      table.string('prefix', 50).notNullable().defaultTo('SO-%(year)s-')
      table.string('suffix', 50).nullable()
      table.integer('padding').notNullable().defaultTo(6)
      table.integer('number_next').notNullable().defaultTo(1)
      table.integer('number_increment').notNullable().defaultTo(1)
      table
        .integer('company_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('companies')
        .onDelete('CASCADE')
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.unique(['company_id', 'code'])
    })
  }

  async down() {
    this.schema.dropTableIfExists(this.tableName)
  }
}
