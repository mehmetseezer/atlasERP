import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Projects Table
    this.schema.createTable('projects', (table) => {
      table.increments('id').primary()
      table.string('name', 255).notNullable()
      table.string('code', 50).notNullable().unique()
      table
        .integer('contact_id')
        .nullable()
        .references('id')
        .inTable('contacts')
        .onDelete('SET NULL')
      table
        .integer('manager_id')
        .nullable()
        .references('id')
        .inTable('hr_employees')
        .onDelete('SET NULL')
      table.string('status', 50).notNullable().defaultTo('in_progress') // planned, in_progress, on_hold, completed, cancelled
      table.integer('priority').notNullable().defaultTo(2) // 1: Düşük, 2: Normal, 3: Yüksek, 4: Kritik
      table.decimal('budget', 12, 2).notNullable().defaultTo(0)
      table.string('start_date', 20).nullable()
      table.string('deadline', 20).nullable()
      table.text('description').nullable()
      table.json('tags').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 2. Project Tasks Table
    this.schema.createTable('project_tasks', (table) => {
      table.increments('id').primary()
      table
        .integer('project_id')
        .notNullable()
        .references('id')
        .inTable('projects')
        .onDelete('CASCADE')
      table.string('title', 255).notNullable()
      table.text('description').nullable()
      table
        .integer('assigned_to')
        .nullable()
        .references('id')
        .inTable('hr_employees')
        .onDelete('SET NULL')
      table.string('stage', 50).notNullable().defaultTo('todo') // todo, in_progress, review, done
      table.integer('priority').notNullable().defaultTo(2) // 1: Düşük, 2: Normal, 3: Yüksek, 4: Kritik
      table.decimal('estimated_hours', 8, 2).notNullable().defaultTo(0)
      table.decimal('spent_hours', 8, 2).notNullable().defaultTo(0)
      table.string('deadline', 20).nullable()
      table.boolean('is_completed').notNullable().defaultTo(false)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable('project_tasks')
    this.schema.dropTable('projects')
  }
}
