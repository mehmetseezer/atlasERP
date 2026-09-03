import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Kalite Kontrol Test Noktaları (Quality Checks)
    if (!(await this.schema.hasTable('quality_checks'))) {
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

    // 2. Kalite Uyarıları & DÖF (Quality Alerts / Corrective Actions)
    if (!(await this.schema.hasTable('quality_alerts'))) {
      this.schema.createTable('quality_alerts', (table) => {
        table.increments('id').primary()
        table.string('code', 50).notNullable().unique() // 'QA-2026-0001'
        table.string('title', 200).notNullable()
        table
          .integer('product_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('SET NULL')
        table.integer('priority').notNullable().defaultTo(2)
        table.string('stage', 30).notNullable().defaultTo('new') // 'new', 'in_progress', 'root_cause', 'solved'
        table.text('root_cause').nullable()
        table.text('action_plan').nullable()
        table.string('author', 100).notNullable().defaultTo('Kalite Sorumlusu')

        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }
  }


  async down() {
    this.schema.dropTableIfExists('quality_alerts')
    this.schema.dropTableIfExists('quality_checks')
  }
}
