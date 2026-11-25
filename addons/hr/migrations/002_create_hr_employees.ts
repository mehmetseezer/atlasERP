import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'hr_employees'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table.string('name', 255).notNullable()
      table.string('job_title', 255).notNullable()
      table
        .integer('department_id')
        .nullable()
        .references('id')
        .inTable('hr_departments')
        .onDelete('SET NULL')
      table.string('email', 255).nullable()
      table.string('phone', 50).nullable()
      table.string('work_location', 255).nullable().defaultTo('Merkez Ofis')
      table.string('employment_type', 50).notNullable().defaultTo('full_time') // full_time | part_time | contractor
      table.string('status', 50).notNullable().defaultTo('active') // active | on_leave | inactive
      table.string('hire_date', 20).nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
