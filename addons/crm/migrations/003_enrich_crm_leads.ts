import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Enrich crm_leads with enterprise CRM fields (source, lost reason/note, tags, next action, won timestamp).
 * Uses schema.table() for full SQLite & PostgreSQL compatibility.
 */
export default class extends BaseSchema {
  protected tableName = 'crm_leads'

  async up() {
    this.schema.table(this.tableName, (table) => {
      table.string('source', 40).nullable().defaultTo('direct')
      table.string('lost_reason', 120).nullable()
      table.text('lost_note').nullable()
      table.string('tags', 255).nullable()
      table.string('next_action_at', 20).nullable()
      table.timestamp('won_at').nullable()
    })
  }

  async down() {
    this.schema.table(this.tableName, (table) => {
      table.dropColumn('source')
      table.dropColumn('lost_reason')
      table.dropColumn('lost_note')
      table.dropColumn('tags')
      table.dropColumn('next_action_at')
      table.dropColumn('won_at')
    })
  }
}
