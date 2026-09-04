import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * CRM lead'lerine kullanıcı atama ve sorumlu bilgisi eklenir.
 * SQLite ADD COLUMN destekler — alterTable yerine schema.table() kullanılır.
 */
export default class extends BaseSchema {
  protected tableName = 'crm_leads'

  async up() {
    this.schema.table(this.tableName, (table) => {
      table.integer('user_id').unsigned().nullable() // soft-ref: users
      table.string('assigned_to', 100).nullable()
    })
  }

  async down() {
    this.schema.table(this.tableName, (table) => {
      table.dropColumn('user_id')
      table.dropColumn('assigned_to')
    })
  }
}
