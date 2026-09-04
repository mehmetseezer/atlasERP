import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Helpdesk ticketlarına eskalasyon alanları eklenir.
 * SQLite ADD COLUMN destekler — alterTable yerine schema.table() kullanılır.
 */
export default class extends BaseSchema {
  protected tableName = 'helpdesk_tickets'

  async up() {
    const hasEscalated = await this.schema.hasColumn(this.tableName, 'is_escalated')
    if (!hasEscalated) {
      this.schema.table(this.tableName, (table) => {
        table.boolean('is_escalated').notNullable().defaultTo(false)
        table.timestamp('escalated_at').nullable()
      })
    }
  }

  async down() {
    const hasEscalated = await this.schema.hasColumn(this.tableName, 'is_escalated')
    if (hasEscalated) {
      this.schema.table(this.tableName, (table) => {
        table.dropColumn('is_escalated')
        table.dropColumn('escalated_at')
      })
    }
  }
}
