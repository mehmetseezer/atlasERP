import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Carilere (Contacts) kredi limiti alanları eklenir.
 * SQLite ADD COLUMN destekler — alterTable yerine schema.table() kullanılır.
 */
export default class extends BaseSchema {
  protected tableName = 'contacts'

  async up() {
    this.schema.table(this.tableName, (table) => {
      table.boolean('use_credit_limit').defaultTo(false)
      table.decimal('credit_limit', 14, 2).defaultTo(0)
    })
  }

  async down() {
    this.schema.table(this.tableName, (table) => {
      table.dropColumn('use_credit_limit')
      table.dropColumn('credit_limit')
    })
  }
}
