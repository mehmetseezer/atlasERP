import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('hr_expenses', (table) => {
      table.increments('id').primary()
      table.string('code', 50).notNullable().unique() // 'EXP-2026-0001'
      table
        .integer('employee_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('hr_employees')
        .onDelete('CASCADE')
      table.date('date').notNullable()
      table.string('category', 50).notNullable().defaultTo('other') // 'travel', 'meals', 'accommodation', 'supplies', 'other'
      table.string('name', 200).notNullable()
      table.decimal('amount', 12, 2).notNullable().defaultTo(0)
      table.decimal('tax_amount', 12, 2).defaultTo(0)
      table.string('receipt_ref', 100).nullable()
      table.string('status', 30).notNullable().defaultTo('draft') // 'draft', 'submitted', 'approved', 'paid', 'rejected'
      table.string('approved_by', 100).nullable()
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('hr_expenses')
  }
}
