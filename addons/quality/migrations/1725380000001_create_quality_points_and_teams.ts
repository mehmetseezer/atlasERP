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
  }

  async down() {
    this.schema.dropTableIfExists('quality_points')
    this.schema.dropTableIfExists('quality_teams')
  }
}
