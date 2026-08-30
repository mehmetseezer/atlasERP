import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('project_tasks', (table) => {
      table.string('start_date', 20).nullable()
      table.integer('progress').defaultTo(0)
      table
        .integer('depends_on_task_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('project_tasks')
        .onDelete('SET NULL')
    })
  }

  async down() {
    this.schema.alterTable('project_tasks', (table) => {
      table.dropColumn('depends_on_task_id')
      table.dropColumn('progress')
      table.dropColumn('start_date')
    })
  }
}
