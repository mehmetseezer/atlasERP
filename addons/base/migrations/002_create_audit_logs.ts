import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'audit_logs'

  async up() {
    this.schema.dropTableIfExists(this.tableName)

    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table.string('module', 50).notNullable().defaultTo('base').index()
      table.string('action', 50).notNullable().index()
      table.string('summary', 255).notNullable()
      table.text('details').nullable() // Esnek serbest metin / string detay
      table.string('entity_type', 50).nullable().index()
      table.integer('entity_id').unsigned().nullable().index()
      table.integer('user_id').unsigned().nullable().index()
      table.string('author', 100).defaultTo('Sistem Yöneticisi')
      table.string('ip_address', 45).nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
