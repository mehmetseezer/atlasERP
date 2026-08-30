import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Ekipman & Makine Bakım Talepleri (Maintenance Requests)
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

    // 2. Üretim Kalite Kontrol Test Noktaları (Quality Checks)
    this.schema.createTable('quality_checks', (table) => {
      table.increments('id').primary()
      table.string('code', 50).notNullable().unique() // 'QC-2026-0001'
      table
        .integer('product_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('CASCADE')
      table
        .integer('mo_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('manufacturing_orders')
        .onDelete('SET NULL')
      table
        .integer('workcenter_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('mrp_workcenters')
        .onDelete('SET NULL')
      table.string('title', 200).notNullable()
      table.string('test_type', 30).notNullable().defaultTo('pass_fail') // 'pass_fail', 'measure'
      table.string('norm_value', 100).nullable()
      table.string('actual_value', 100).nullable()
      table.string('status', 30).notNullable().defaultTo('none') // 'none', 'pass', 'fail'
      table.string('inspector_name', 100).notNullable().defaultTo('Kalite Kontrol Uzmanı')
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('quality_checks')
    this.schema.dropTableIfExists('maintenance_requests')
  }
}
