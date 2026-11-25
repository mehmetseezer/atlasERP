import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'hr_leaves'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table
        .integer('employee_id')
        .notNullable()
        .references('id')
        .inTable('hr_employees')
        .onDelete('CASCADE')
      table.string('leave_type', 50).notNullable().defaultTo('annual') // annual | sick | unpaid | other
      table.string('start_date', 20).notNullable()
      table.string('end_date', 20).notNullable()
      table.integer('days').notNullable().defaultTo(1)
      table.string('status', 50).notNullable().defaultTo('draft') // draft | approved | rejected
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
