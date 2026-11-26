import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Migration 009: Enterprise HR Upgrade
 * - Extends hr_employees (compensation, IBAN, TCKN, manager hierarchy, user link, custom_fields)
 * - Extends hr_payslips (journal_entry_id idempotency lock, bonus, deduction, overtime)
 * - Creates hr_settings (persistent customizable HR configuration)
 * - Creates hr_attendances, hr_assets, hr_checklists, hr_appraisals
 */
export default class extends BaseSchema {
  async up() {
    // 1. Extend hr_employees
    if (await this.schema.hasTable('hr_employees')) {
      const empCols: Array<{ name: string; add: (table: any) => void }> = [
        { name: 'base_salary', add: (t) => t.decimal('base_salary', 14, 2).defaultTo(0) },
        { name: 'currency_code', add: (t) => t.string('currency_code', 10).defaultTo('TRY') },
        { name: 'iban', add: (t) => t.string('iban', 50).nullable() },
        { name: 'national_id', add: (t) => t.string('national_id', 30).nullable() },
        { name: 'manager_id', add: (t) => t.integer('manager_id').unsigned().nullable().index() },
        { name: 'user_id', add: (t) => t.integer('user_id').unsigned().nullable().index() },
        { name: 'birth_date', add: (t) => t.string('birth_date', 20).nullable() },
        { name: 'emergency_contact', add: (t) => t.string('emergency_contact', 255).nullable() },
        { name: 'termination_date', add: (t) => t.string('termination_date', 20).nullable() },
        { name: 'custom_fields', add: (t) => t.text('custom_fields').nullable() },
      ]

      for (const col of empCols) {
        if (!(await this.schema.hasColumn('hr_employees', col.name))) {
          this.schema.alterTable('hr_employees', (table) => col.add(table))
        }
      }
    }

    // 2. Extend hr_payslips
    if (await this.schema.hasTable('hr_payslips')) {
      const payCols: Array<{ name: string; add: (table: any) => void }> = [
        {
          name: 'journal_entry_id',
          add: (t) => t.integer('journal_entry_id').unsigned().nullable().index(),
        },
        { name: 'bonus_amount', add: (t) => t.decimal('bonus_amount', 14, 2).defaultTo(0) },
        { name: 'deduction_amount', add: (t) => t.decimal('deduction_amount', 14, 2).defaultTo(0) },
        { name: 'overtime_hours', add: (t) => t.decimal('overtime_hours', 8, 2).defaultTo(0) },
        { name: 'overtime_amount', add: (t) => t.decimal('overtime_amount', 14, 2).defaultTo(0) },
      ]

      for (const col of payCols) {
        if (!(await this.schema.hasColumn('hr_payslips', col.name))) {
          this.schema.alterTable('hr_payslips', (table) => col.add(table))
        }
      }
    }

    // 3. Persistent HR Settings table
    if (!(await this.schema.hasTable('hr_settings'))) {
      this.schema.createTable('hr_settings', (table) => {
        table.increments('id').primary()
        table.integer('company_id').unsigned().nullable().index()
        table.integer('default_annual_leave_days').notNullable().defaultTo(14)
        table.integer('probation_months').notNullable().defaultTo(2)
        table.integer('weekly_work_hours').notNullable().defaultTo(45)
        table.decimal('overtime_multiplier', 5, 2).notNullable().defaultTo(1.5)
        table.boolean('require_manager_approval').notNullable().defaultTo(true)
        table.boolean('auto_notify_applicant').notNullable().defaultTo(true)
        table.text('custom_field_schema').nullable()
        table.timestamp('created_at')
        table.timestamp('updated_at')
      })
    }

    // 4. Attendance / Time Tracking table
    if (!(await this.schema.hasTable('hr_attendances'))) {
      this.schema.createTable('hr_attendances', (table) => {
        table.increments('id').primary()
        table
          .integer('employee_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('hr_employees')
          .onDelete('CASCADE')
        table.string('date', 20).notNullable().index()
        table.string('check_in', 20).notNullable()
        table.string('check_out', 20).nullable()
        table.decimal('worked_hours', 8, 2).notNullable().defaultTo(0)
        table.decimal('overtime_hours', 8, 2).notNullable().defaultTo(0)
        table.string('status', 30).notNullable().defaultTo('present') // present | late | remote | half_day
        table.text('notes').nullable()
        table.timestamp('created_at')
        table.timestamp('updated_at')
      })
    }

    // 5. Employee Assets / Equipment Assignment table
    if (!(await this.schema.hasTable('hr_assets'))) {
      this.schema.createTable('hr_assets', (table) => {
        table.increments('id').primary()
        table
          .integer('employee_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('hr_employees')
          .onDelete('CASCADE')
        table.string('code', 50).notNullable().unique()
        table.string('name', 200).notNullable()
        table.string('category', 50).notNullable().defaultTo('laptop') // laptop | phone | vehicle | access_card | other
        table.string('serial_number', 120).nullable()
        table.string('assigned_date', 20).notNullable()
        table.string('returned_date', 20).nullable()
        table.string('status', 30).notNullable().defaultTo('assigned') // assigned | returned | lost | damaged
        table.text('notes').nullable()
        table.timestamp('created_at')
        table.timestamp('updated_at')
      })
    }

    // 6. Onboarding / Offboarding Checklists table
    if (!(await this.schema.hasTable('hr_checklists'))) {
      this.schema.createTable('hr_checklists', (table) => {
        table.increments('id').primary()
        table
          .integer('employee_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('hr_employees')
          .onDelete('CASCADE')
        table.string('type', 30).notNullable().defaultTo('onboarding') // onboarding | offboarding
        table.string('title', 255).notNullable()
        table.boolean('is_completed').notNullable().defaultTo(false)
        table.string('completed_at', 30).nullable()
        table.string('due_date', 20).nullable()
        table.text('notes').nullable()
        table.timestamp('created_at')
        table.timestamp('updated_at')
      })
    }

    // 7. Performance Appraisals table
    if (!(await this.schema.hasTable('hr_appraisals'))) {
      this.schema.createTable('hr_appraisals', (table) => {
        table.increments('id').primary()
        table
          .integer('employee_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('hr_employees')
          .onDelete('CASCADE')
        table.integer('reviewer_id').unsigned().nullable()
        table.string('period', 30).notNullable() // e.g. 2026-Q4 or 2026-Annual
        table.decimal('score', 4, 2).notNullable().defaultTo(3.0) // 1.0 - 5.0
        table.text('goals_summary').nullable()
        table.text('strengths').nullable()
        table.text('improvements').nullable()
        table.string('status', 30).notNullable().defaultTo('draft') // draft | completed | acknowledged
        table.text('notes').nullable()
        table.timestamp('created_at')
        table.timestamp('updated_at')
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('hr_appraisals')
    this.schema.dropTableIfExists('hr_checklists')
    this.schema.dropTableIfExists('hr_assets')
    this.schema.dropTableIfExists('hr_attendances')
    this.schema.dropTableIfExists('hr_settings')
  }
}
