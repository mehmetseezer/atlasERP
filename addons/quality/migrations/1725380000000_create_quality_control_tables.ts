import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Kalite Ekipleri (Quality Teams)
    if (!(await this.schema.hasTable('quality_teams'))) {
      this.schema.createTable('quality_teams', (table) => {
        table.increments('id').primary()
        table.string('code', 30).notNullable().unique() // 'IQC', 'IPQC', 'OQC'
        table.string('name', 100).notNullable()
        table.string('lead_name', 100).notNullable()
        table.string('email', 100).nullable()
        table.string('color', 20).notNullable().defaultTo('#06b6d4')

        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 2. Kalite Kontrol Noktaları / Kuralları (Quality Points)
    if (!(await this.schema.hasTable('quality_points'))) {
      this.schema.createTable('quality_points', (table) => {
        table.increments('id').primary()
        table.string('code', 50).notNullable().unique() // 'QCP-2026-0001'
        table.string('title', 200).notNullable()
        table
          .integer('product_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('SET NULL')
        table.string('operation_type', 30).notNullable().defaultTo('receipt') // 'receipt', 'delivery', 'manufacturing'
        table.string('test_type', 30).notNullable().defaultTo('pass_fail') // 'pass_fail', 'measure', 'instructions'
        table.string('norm_value', 100).nullable()
        table.float('tolerance_min').nullable()
        table.float('tolerance_max').nullable()
        table.string('norm_unit', 30).nullable()
        table.string('frequency', 30).notNullable().defaultTo('all') // 'all', 'random', 'periodic'
        table.integer('random_percentage').notNullable().defaultTo(100)
        table.string('team', 50).notNullable().defaultTo('IQC')
        table.text('instructions').nullable()
        table.boolean('active').notNullable().defaultTo(true)

        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 3. Kalite Kontrol Test Noktaları (Quality Checks)
    if (!(await this.schema.hasTable('quality_checks'))) {
      this.schema.createTable('quality_checks', (table) => {
        table.increments('id').primary()
        table.string('code', 50).notNullable().unique() // 'QC-2026-0001'
        table
          .integer('point_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('quality_points')
          .onDelete('SET NULL')
        table
          .integer('product_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('CASCADE')
        table.integer('lot_id').unsigned().nullable()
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
        table.string('operation_type', 30).notNullable().defaultTo('receipt')
        table.string('test_type', 30).notNullable().defaultTo('pass_fail') // 'pass_fail', 'measure'
        table.string('norm_value', 100).nullable()
        table.float('tolerance_min').nullable()
        table.float('tolerance_max').nullable()
        table.string('norm_unit', 30).nullable()
        table.string('actual_value', 100).nullable()
        table.float('actual_measure').nullable()
        table.string('status', 30).notNullable().defaultTo('none') // 'none', 'pass', 'fail'
        table.text('failure_reason').nullable()
        table.string('team', 50).notNullable().defaultTo('IQC')
        table.string('inspector_name', 100).notNullable().defaultTo('Kalite Kontrol Uzmanı')
        table.text('notes').nullable()

        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 4. Kalite Uyarıları & DÖF (Quality Alerts / CAPA)
    if (!(await this.schema.hasTable('quality_alerts'))) {
      this.schema.createTable('quality_alerts', (table) => {
        table.increments('id').primary()
        table.string('code', 50).notNullable().unique() // 'QA-2026-0001'
        table.string('title', 200).notNullable()
        table
          .integer('check_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('quality_checks')
          .onDelete('SET NULL')
        table
          .integer('product_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('SET NULL')
        table
          .integer('partner_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('contacts')
          .onDelete('SET NULL')
        table.integer('priority').notNullable().defaultTo(2)
        table.string('stage', 30).notNullable().defaultTo('new') // 'new', 'in_progress', 'root_cause', 'action_taken', 'solved'
        table.string('root_cause_type', 50).notNullable().defaultTo('process')
        table.text('root_cause').nullable()
        table.text('action_plan').nullable()
        table.string('author', 100).notNullable().defaultTo('Kalite Sorumlusu')
        table.string('assigned_to', 100).nullable()

        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('quality_alerts')
    this.schema.dropTableIfExists('quality_checks')
    this.schema.dropTableIfExists('quality_points')
    this.schema.dropTableIfExists('quality_teams')
  }
}
