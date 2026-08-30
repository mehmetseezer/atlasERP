import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('hr_leave_allocations', (table) => {
      table.increments('id').primary()
      table
        .integer('employee_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('hr_employees')
        .onDelete('CASCADE')
      table.integer('year').notNullable().defaultTo(new Date().getFullYear())
      table.float('total_days').notNullable().defaultTo(14)
      table.float('used_days').notNullable().defaultTo(0)
      table.float('remaining_days').notNullable().defaultTo(14)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('hr_leave_allocations')
  }
}
