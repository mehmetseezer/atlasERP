import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Ekipman & Makine Bakım Talepleri (Maintenance Requests)
    if (!(await this.schema.hasTable('maintenance_requests'))) {
      this.schema.createTable('maintenance_requests', (table) => {
        table.increments('id').primary()
        table.string('code', 50).notNullable().unique() // 'MNT-2026-0001'
        table.string('name', 200).notNullable()
        table
          .integer('workcenter_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('mrp_workcenters')
          .onDelete('SET NULL')
        table.string('maintenance_type', 30).notNullable().defaultTo('corrective') // 'corrective', 'preventive'
        table.string('technician_name', 100).nullable().defaultTo('Bakım Teknisyeni')
        table.date('request_date').notNullable()
        table.date('schedule_date').nullable()
        table.integer('priority').notNullable().defaultTo(2) // 1=Low, 2=Normal, 3=High
        table.float('duration_hours').notNullable().defaultTo(1)
        table.string('stage', 30).notNullable().defaultTo('new') // 'new', 'in_progress', 'repaired', 'scrap'
        table.text('description').nullable()

        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('maintenance_requests')
  }
}

