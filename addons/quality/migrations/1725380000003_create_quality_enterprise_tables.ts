import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    if (!(await this.schema.hasTable('quality_settings'))) {
      this.schema.createTable('quality_settings', (table) => {
        table.increments('id').notNullable()
        table.integer('company_id').unsigned().notNullable().unique()
        table.string('check_prefix', 16).notNullable().defaultTo('QC-')
        table.string('alert_prefix', 16).notNullable().defaultTo('QA-')
        table.string('quarantine_prefix', 16).notNullable().defaultTo('QRN-')
        table.string('default_aql_level', 16).notNullable().defaultTo('1.5')
        table.boolean('auto_quarantine_on_fail').notNullable().defaultTo(true)
        table.boolean('auto_ncr_on_fail').notNullable().defaultTo(true)
        table.boolean('block_mrp_on_open_ncr').notNullable().defaultTo(false)
        table.decimal('target_fpy_pct', 5, 2).notNullable().defaultTo(98.0)
        table.integer('calibration_alert_days').notNullable().defaultTo(30)
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    if (!(await this.schema.hasTable('quality_quarantines'))) {
      this.schema.createTable('quality_quarantines', (table) => {
        table.increments('id').notNullable()
        table.string('code', 32).notNullable().unique()
        table
          .integer('product_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('CASCADE')
        table
          .integer('check_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('quality_checks')
          .onDelete('SET NULL')
        table.string('lot_number', 64).nullable()
        table.decimal('quantity', 12, 2).notNullable().defaultTo(1)
        table.string('source_type', 32).notNullable().defaultTo('incoming') // incoming | production | customer_return | internal
        table.string('status', 32).notNullable().defaultTo('quarantined') // quarantined | released | rework | returned_vendor | scrapped
        table.string('reason', 255).notNullable()
        table.string('usage_decision_by', 120).nullable()
        table.timestamp('usage_decision_at').nullable()
        table.text('notes').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.index(['status', 'created_at'])
        table.index(['product_id', 'status'])
      })
    }

    if (!(await this.schema.hasTable('quality_calibrations'))) {
      this.schema.createTable('quality_calibrations', (table) => {
        table.increments('id').notNullable()
        table.string('equipment_code', 32).notNullable().unique()
        table.string('equipment_name', 160).notNullable()
        table.string('serial_number', 80).nullable()
        table.string('location', 120).nullable()
        table.integer('calibration_interval_days').notNullable().defaultTo(365)
        table.string('last_calibrated_on', 16).notNullable()
        table.string('next_due_on', 16).notNullable()
        table.string('certificate_no', 80).nullable()
        table.string('calibrated_by', 120).nullable()
        table.string('status', 32).notNullable().defaultTo('valid') // valid | due_soon | overdue | out_of_service
        table.text('notes').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.index(['status', 'next_due_on'])
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('quality_calibrations')
    this.schema.dropTableIfExists('quality_quarantines')
    this.schema.dropTableIfExists('quality_settings')
  }
}
