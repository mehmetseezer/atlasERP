import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('project_timesheets', (table) => {
      table.increments('id').primary()
      table
        .integer('project_id')
        .notNullable()
        .references('id')
        .inTable('projects')
        .onDelete('CASCADE')
      table
        .integer('task_id')
        .nullable()
        .references('id')
        .inTable('project_tasks')
        .onDelete('CASCADE')
      table
        .integer('employee_id')
        .nullable()
        .references('id')
        .inTable('hr_employees')
        .onDelete('SET NULL')
      table.string('date', 20).notNullable()
      table.decimal('hours', 8, 2).notNullable().defaultTo(0)
      table.text('description').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable('project_timesheets')
  }
}
