import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    if (!(await this.schema.hasTable('mrp_settings'))) {
      this.schema.createTable('mrp_settings', (table) => {
        table.increments('id').notNullable()
        table.integer('company_id').unsigned().notNullable().unique()
        table.string('order_prefix', 16).notNullable().defaultTo('MO-')
        table.string('bom_prefix', 16).notNullable().defaultTo('BOM-')
        table.boolean('auto_consume').notNullable().defaultTo(true)
        table.boolean('auto_reserve_materials').notNullable().defaultTo(true)
        table.boolean('enforce_quality_gate').notNullable().defaultTo(false)
        table.boolean('allow_negative_consumption').notNullable().defaultTo(false)
        table.decimal('standard_oee_target', 5, 2).notNullable().defaultTo(85.0)
        table.decimal('shift_hours', 5, 2).notNullable().defaultTo(8.0)
        table.integer('shifts_per_day').notNullable().defaultTo(2)
        table.integer('planning_horizon_days').notNullable().defaultTo(14)
        table.decimal('default_scrap_allowance_pct', 5, 2).notNullable().defaultTo(2.0)
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    if (!(await this.schema.hasTable('mrp_downtime_logs'))) {
      this.schema.createTable('mrp_downtime_logs', (table) => {
        table.increments('id').notNullable()
        table
          .integer('workcenter_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('mrp_workcenters')
          .onDelete('CASCADE')
        table
          .integer('mo_operation_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('manufacturing_order_operations')
          .onDelete('SET NULL')
        table.string('category', 32).notNullable().defaultTo('unplanned') // unplanned | planned | changeover | material_wait
        table.string('reason_code', 64).notNullable().defaultTo('breakdown')
        table.decimal('duration_minutes', 10, 2).notNullable().defaultTo(0)
        table.string('occurred_on', 16).notNullable()
        table.string('recorded_by', 120).nullable()
        table.text('notes').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.index(['workcenter_id', 'occurred_on'])
        table.index(['category', 'occurred_on'])
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('mrp_downtime_logs')
    this.schema.dropTableIfExists('mrp_settings')
  }
}
