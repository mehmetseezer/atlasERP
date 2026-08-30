import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Açık İş Pozisyonları
    this.schema.createTable('hr_job_positions', (table) => {
      table.increments('id').primary()
      table.string('name', 150).notNullable()
      table
        .integer('department_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('hr_departments')
        .onDelete('SET NULL')
      table.integer('expected_employees').notNullable().defaultTo(1)
      table.string('status', 30).notNullable().defaultTo('recruiting') // 'recruiting', 'closed'
      table.text('description').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 2. Aday Başvuruları & Mülakat Hunisi
    this.schema.createTable('hr_applicants', (table) => {
      table.increments('id').primary()
      table
        .integer('job_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('hr_job_positions')
        .onDelete('CASCADE')
      table.string('name', 150).notNullable()
      table.string('email', 150).notNullable()
      table.string('phone', 50).nullable()
      table.string('stage', 30).notNullable().defaultTo('initial') // 'initial', 'interview', 'offer', 'hired', 'refused'
      table.integer('evaluation_score').defaultTo(3) // 1-5
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('hr_applicants')
    this.schema.dropTableIfExists('hr_job_positions')
  }
}
