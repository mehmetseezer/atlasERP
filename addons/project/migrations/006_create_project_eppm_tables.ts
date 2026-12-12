import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Project Programs (Portfolio & Program Management)
    if (!(await this.schema.hasTable('project_programs'))) {
      this.schema.createTable('project_programs', (table) => {
        table.increments('id').notNullable()
        table.integer('company_id').unsigned().notNullable().defaultTo(1)
        table.string('code', 32).notNullable().unique()
        table.string('name', 180).notNullable()
        table.text('description').nullable()
        table
          .integer('sponsor_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('hr_employees')
          .onDelete('SET NULL')
        table.decimal('budget', 14, 2).notNullable().defaultTo(0)
        table.string('status', 24).notNullable().defaultTo('active') // planned | active | on_hold | completed
        table.string('start_date', 16).nullable()
        table.string('end_date', 16).nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.index(['company_id', 'status'])
      })
    }

    // 2. Reusable Project & WBS Templates
    if (!(await this.schema.hasTable('project_templates'))) {
      this.schema.createTable('project_templates', (table) => {
        table.increments('id').notNullable()
        table.integer('company_id').unsigned().notNullable().defaultTo(1)
        table.string('code', 32).notNullable().unique()
        table.string('name', 180).notNullable()
        table.string('category', 48).notNullable().defaultTo('customer') // internal | customer | it | manufacturing | construction | rd | strategic
        table.string('default_billing_type', 32).notNullable().defaultTo('time_and_material')
        table.decimal('default_budget', 14, 2).notNullable().defaultTo(0)
        table.text('wbs_template_json').nullable()
        table.text('description').nullable()
        table.boolean('is_active').notNullable().defaultTo(true)
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 3. Task Dependencies (FS / SS / FF / SF + Lag Days for CPM)
    if (!(await this.schema.hasTable('project_task_dependencies'))) {
      this.schema.createTable('project_task_dependencies', (table) => {
        table.increments('id').notNullable()
        table
          .integer('project_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('projects')
          .onDelete('CASCADE')
        table
          .integer('predecessor_task_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('project_tasks')
          .onDelete('CASCADE')
        table
          .integer('successor_task_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('project_tasks')
          .onDelete('CASCADE')
        table.string('dependency_type', 8).notNullable().defaultTo('FS') // FS | SS | FF | SF
        table.integer('lag_days').notNullable().defaultTo(0)
        table.timestamp('created_at').notNullable()

        table.unique(['predecessor_task_id', 'successor_task_id'])
        table.index(['project_id'])
      })
    }

    // 4. Project Baselines (Schedule & Cost Baseline Snapshots)
    if (!(await this.schema.hasTable('project_baselines'))) {
      this.schema.createTable('project_baselines', (table) => {
        table.increments('id').notNullable()
        table
          .integer('project_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('projects')
          .onDelete('CASCADE')
        table.string('name', 120).notNullable()
        table.decimal('planned_budget', 14, 2).notNullable().defaultTo(0)
        table.decimal('planned_hours', 12, 2).notNullable().defaultTo(0)
        table.string('baseline_end_date', 16).nullable()
        table.text('snapshot_json').nullable()
        table.string('created_by', 120).nullable()
        table.timestamp('created_at').notNullable()

        table.index(['project_id', 'created_at'])
      })
    }

    // 5. Non-destructive EPPM columns on projects table (checked per-column for idempotency)
    const [hasProgramId, hasCategory, hasLifecycle, hasCompanyId] = await Promise.all([
      this.schema.hasColumn('projects', 'program_id'),
      this.schema.hasColumn('projects', 'category'),
      this.schema.hasColumn('projects', 'lifecycle_stage'),
      this.schema.hasColumn('projects', 'company_id'),
    ])
    if (!hasProgramId || !hasCategory || !hasLifecycle || !hasCompanyId) {
      this.schema.alterTable('projects', (table) => {
        if (!hasProgramId) table.integer('program_id').unsigned().nullable()
        if (!hasCategory) table.string('category', 48).notNullable().defaultTo('customer')
        if (!hasLifecycle) table.string('lifecycle_stage', 32).notNullable().defaultTo('active')
        if (!hasCompanyId) table.integer('company_id').unsigned().notNullable().defaultTo(1)
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('project_baselines')
    this.schema.dropTableIfExists('project_task_dependencies')
    this.schema.dropTableIfExists('project_templates')
    this.schema.dropTableIfExists('project_programs')
  }
}
