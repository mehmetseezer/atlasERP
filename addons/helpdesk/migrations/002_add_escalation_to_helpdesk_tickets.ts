import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'helpdesk_tickets'

  async up() {
    const hasEscalated = await this.schema.hasColumn(this.tableName, 'is_escalated')
    if (!hasEscalated) {
      this.schema.alterTable(this.tableName, (table) => {
        table.boolean('is_escalated').notNullable().defaultTo(false)
        table.timestamp('escalated_at').nullable()
      })
    }
  }

  async down() {
    const hasEscalated = await this.schema.hasColumn(this.tableName, 'is_escalated')
    if (hasEscalated) {
      this.schema.alterTable(this.tableName, (table) => {
        table.dropColumn('is_escalated')
        table.dropColumn('escalated_at')
      })
    }
  }
}
