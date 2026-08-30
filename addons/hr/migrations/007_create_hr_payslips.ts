import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('hr_payslips', (table) => {
      table.increments('id').primary()
      table.string('code', 50).notNullable().unique() // 'PAY-2026-08-0001'
      table
        .integer('employee_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('hr_employees')
        .onDelete('CASCADE')
      table.string('period', 7).notNullable() // '2026-08'
      table.float('gross_salary').notNullable().defaultTo(0)
      table.float('sgk_worker').notNullable().defaultTo(0)
      table.float('unemployment_worker').notNullable().defaultTo(0)
      table.float('income_tax').notNullable().defaultTo(0)
      table.float('stamp_tax').notNullable().defaultTo(0)
      table.float('net_salary').notNullable().defaultTo(0)
      table.float('sgk_employer').notNullable().defaultTo(0)
      table.float('unemployment_employer').notNullable().defaultTo(0)
      table.float('total_cost').notNullable().defaultTo(0)
      table.string('status', 30).notNullable().defaultTo('draft') // 'draft', 'confirmed', 'paid'
      table.date('payment_date').nullable()
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('hr_payslips')
  }
}
