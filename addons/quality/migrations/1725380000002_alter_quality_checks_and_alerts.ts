import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. quality_checks tablosunu genişlet
    if (await this.schema.hasTable('quality_checks')) {
      this.schema.alterTable('quality_checks', (table) => {
        table.integer('point_id').unsigned().nullable()
        table.integer('lot_id').unsigned().nullable()
        table.string('operation_type', 30).notNullable().defaultTo('receipt')
        table.float('tolerance_min').nullable()
        table.float('tolerance_max').nullable()
        table.string('norm_unit', 30).nullable()
        table.float('actual_measure').nullable()
        table.text('failure_reason').nullable()
        table.string('team', 50).notNullable().defaultTo('IQC')
      })
    }

    // 2. quality_alerts tablosunu genişlet
    if (await this.schema.hasTable('quality_alerts')) {
      this.schema.alterTable('quality_alerts', (table) => {
        table.integer('check_id').unsigned().nullable()
        table.integer('partner_id').unsigned().nullable()
        table.string('root_cause_type', 50).notNullable().defaultTo('process')
        table.string('assigned_to', 100).nullable()
      })
    }
  }

  async down() {
    // SQLite does not support easy dropColumn without recreation in older versions, alterTable is sufficient
  }
}
