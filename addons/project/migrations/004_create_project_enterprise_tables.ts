import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    if (!(await this.schema.hasTable('project_settings'))) {
      this.schema.createTable('project_settings', (table) => {
        table.increments('id').notNullable()
        table.integer('company_id').unsigned().notNullable().unique()
        table.string('project_code_prefix', 16).notNullable().defaultTo('PRJ-')
        table.decimal('default_hourly_rate', 12, 2).notNullable().defaultTo(1250.0)
        table.string('default_billing_type', 32).notNullable().defaultTo('time_and_material') // time_and_material | fixed_price | non_billable
        table.decimal('target_utilization_pct', 5, 2).notNullable().defaultTo(80.0)
        table.decimal('weekly_capacity_hours', 5, 2).notNullable().defaultTo(40.0)
        table.decimal('budget_warning_threshold_pct', 5, 2).notNullable().defaultTo(85.0)
        table.boolean('enable_time_tracking').notNullable().defaultTo(true)
        table.boolean('require_timesheet_approval').notNullable().defaultTo(false)
        table.boolean('auto_create_from_sales').notNullable().defaultTo(true)
        table.boolean('enable_deadline_alerts').notNullable().defaultTo(true)
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    if (!(await this.schema.hasTable('project_milestones'))) {
      this.schema.createTable('project_milestones', (table) => {
        table.increments('id').notNullable()
        table
          .integer('project_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('projects')
          .onDelete('CASCADE')
        table.string('code', 32).notNullable().unique()
        table.string('title', 180).notNullable()
        table.string('due_date', 16).notNullable()
        table.string('completed_date', 16).nullable()
        table.decimal('billing_amount', 14, 2).notNullable().defaultTo(0)
        table.boolean('is_billable').notNullable().defaultTo(true)
        table.string('status', 32).notNullable().defaultTo('planned') // planned | in_progress | ready_to_bill | billed
        table.string('approved_by', 120).nullable()
        table.text('notes').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.index(['project_id', 'status'])
        table.index(['due_date', 'status'])
      })
    }

    if (!(await this.schema.hasTable('project_risks'))) {
      this.schema.createTable('project_risks', (table) => {
        table.increments('id').notNullable()
        table
          .integer('project_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('projects')
          .onDelete('CASCADE')
        table
          .integer('owner_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('hr_employees')
          .onDelete('SET NULL')
        table.string('code', 32).notNullable().unique()
        table.string('entry_type', 32).notNullable().defaultTo('risk') // risk | issue | change_request | decision
        table.string('title', 200).notNullable()
        table.integer('probability').notNullable().defaultTo(3) // 1..5
        table.integer('impact').notNullable().defaultTo(3) // 1..5
        table.decimal('financial_impact', 14, 2).notNullable().defaultTo(0)
        table.string('status', 32).notNullable().defaultTo('open') // open | mitigating | escalated | closed
        table.text('mitigation_plan').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.index(['project_id', 'status'])
        table.index(['entry_type', 'status'])
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('project_risks')
    this.schema.dropTableIfExists('project_milestones')
    this.schema.dropTableIfExists('project_settings')
  }
}
