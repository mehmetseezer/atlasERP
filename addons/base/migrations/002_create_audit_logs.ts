import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'audit_logs'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table.string('entity_type', 50).notNullable().index()
      table.integer('entity_id').unsigned().notNullable().index()
      table.string('action', 50).notNullable()
      table.string('summary', 255).notNullable()
      table.text('details').nullable()
      table.string('author', 100).defaultTo('Sistem Yöneticisi')

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
