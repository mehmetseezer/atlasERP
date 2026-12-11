import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'contact_settings'

  async up() {
    if (!(await this.schema.hasTable(this.tableName))) {
      this.schema.createTable(this.tableName, (table) => {
        table.increments('id').notNullable()
        table.string('key', 120).notNullable().unique()
        table.text('value').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists(this.tableName)
  }
}
