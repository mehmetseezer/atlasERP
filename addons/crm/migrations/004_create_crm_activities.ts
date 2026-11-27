import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Create crm_activities table for enterprise CRM follow-ups (calls, meetings, emails, tasks, notes).
 */
export default class extends BaseSchema {
  protected tableName = 'crm_activities'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table
        .integer('lead_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('crm_leads')
        .onDelete('CASCADE')
        .index()
      table.string('type', 30).notNullable().defaultTo('note') // call | meeting | email | task | note
      table.string('title', 255).notNullable()
      table.text('description').nullable()
      table.string('due_date', 20).nullable() // YYYY-MM-DD
      table.boolean('is_completed').notNullable().defaultTo(false)
      table.timestamp('completed_at').nullable()
      table.integer('user_id').unsigned().nullable()
      table.string('created_by_name', 120).nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
