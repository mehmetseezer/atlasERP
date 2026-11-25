import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'account_taxes'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      table.string('name', 64).notNullable()
      table.decimal('rate', 5, 2).notNullable().defaultTo(0.0)
      table.string('type', 16).notNullable().defaultTo('percentage')
      table.boolean('is_active').notNullable().defaultTo(true)
      table
        .integer('company_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('companies')
        .onDelete('CASCADE')

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.index(['company_id', 'is_active'])
      table.index(['company_id', 'rate'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
