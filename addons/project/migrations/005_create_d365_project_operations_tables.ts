import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Upgrade project_tasks with Dynamics 365 WBS hierarchy & financial fields
    const hasParentTask = await this.schema.hasColumn('project_tasks', 'parent_task_id')
    if (!hasParentTask) {
      this.schema.alterTable('project_tasks', (table) => {
        table.integer('parent_task_id').unsigned().nullable()
        table.string('wbs_code', 32).nullable()
        table.string('role_name', 80).nullable()
        table.string('billing_type', 24).notNullable().defaultTo('chargeable') // chargeable | non_chargeable | complimentary
        table.decimal('unit_cost', 12, 2).notNullable().defaultTo(650.0)
        table.decimal('unit_bill_rate', 12, 2).notNullable().defaultTo(1250.0)
      })
    }

    // 2. Upgrade project_timesheets with Dynamics 365 Approval & Billing fields
    const hasApprovalStatus = await this.schema.hasColumn('project_timesheets', 'approval_status')
    if (!hasApprovalStatus) {
      this.schema.alterTable('project_timesheets', (table) => {
        table.string('billing_type', 24).notNullable().defaultTo('chargeable')
        table.string('approval_status', 24).notNullable().defaultTo('submitted') // draft | submitted | approved | rejected | invoiced
        table.decimal('cost_rate', 12, 2).notNullable().defaultTo(650.0)
        table.decimal('bill_rate', 12, 2).notNullable().defaultTo(1250.0)
        table.string('approved_by', 120).nullable()
        table.timestamp('approved_at').nullable()
      })
    }

    // 3. Dynamics 365 Project Contracts (msdyn_projectcontract)
    if (!(await this.schema.hasTable('project_contracts'))) {
      this.schema.createTable('project_contracts', (table) => {
        table.increments('id').notNullable()
        table.string('code', 32).notNullable().unique()
        table.string('title', 180).notNullable()
        table
          .integer('project_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('projects')
          .onDelete('CASCADE')
        table
          .integer('contact_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('contacts')
          .onDelete('SET NULL')
        table.string('billing_method', 32).notNullable().defaultTo('time_and_material') // time_and_material | fixed_price
        table.decimal('contract_value', 14, 2).notNullable().defaultTo(0)
        table.decimal('billed_amount', 14, 2).notNullable().defaultTo(0)
        table.string('start_date', 16).nullable()
        table.string('end_date', 16).nullable()
        table.string('status', 24).notNullable().defaultTo('active') // draft | active | on_hold | closed
        table.text('notes').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.index(['project_id', 'status'])
      })
    }

    // 4. Dynamics 365 Universal Resource Bookings (msdyn_bookableresourcebooking)
    if (!(await this.schema.hasTable('project_resource_bookings'))) {
      this.schema.createTable('project_resource_bookings', (table) => {
        table.increments('id').notNullable()
        table
          .integer('project_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('projects')
          .onDelete('CASCADE')
        table
          .integer('employee_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('hr_employees')
          .onDelete('CASCADE')
        table.string('role_name', 80).notNullable().defaultTo('Danışman')
        table.string('booking_type', 20).notNullable().defaultTo('hard') // hard | soft
        table.string('start_date', 16).notNullable()
        table.string('end_date', 16).notNullable()
        table.decimal('allocated_hours', 10, 2).notNullable().defaultTo(40)
        table.string('status', 24).notNullable().defaultTo('committed') // proposed | committed | completed | cancelled
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.index(['project_id', 'status'])
        table.index(['employee_id', 'start_date'])
      })
    }

    // 5. Dynamics 365 Project Expense Entries (msdyn_expense)
    if (!(await this.schema.hasTable('project_expenses'))) {
      this.schema.createTable('project_expenses', (table) => {
        table.increments('id').notNullable()
        table.string('code', 32).notNullable().unique()
        table
          .integer('project_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('projects')
          .onDelete('CASCADE')
        table
          .integer('employee_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('hr_employees')
          .onDelete('SET NULL')
        table.string('category', 32).notNullable().defaultTo('travel') // travel | lodging | meals | software | materials | other
        table.string('expense_date', 16).notNullable()
        table.decimal('amount', 14, 2).notNullable().defaultTo(0)
        table.boolean('is_billable').notNullable().defaultTo(true)
        table.string('approval_status', 24).notNullable().defaultTo('submitted') // draft | submitted | approved | rejected | invoiced
        table.string('description', 255).notNullable()
        table.string('approved_by', 120).nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.index(['project_id', 'approval_status'])
      })
    }

    // 6. Dynamics 365 Project Actuals Ledger (msdyn_actual)
    if (!(await this.schema.hasTable('project_actuals'))) {
      this.schema.createTable('project_actuals', (table) => {
        table.increments('id').notNullable()
        table.string('code', 32).notNullable().unique()
        table
          .integer('project_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('projects')
          .onDelete('CASCADE')
        table
          .integer('contract_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('project_contracts')
          .onDelete('SET NULL')
        table
          .integer('employee_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('hr_employees')
          .onDelete('SET NULL')
        table.string('transaction_type', 24).notNullable().defaultTo('cost') // cost | unbilled_sales | billed_sales
        table.string('transaction_class', 24).notNullable().defaultTo('time') // time | expense | milestone | fee
        table.string('transaction_date', 16).notNullable()
        table.decimal('quantity', 12, 2).notNullable().defaultTo(1)
        table.decimal('unit_price', 14, 2).notNullable().defaultTo(0)
        table.decimal('amount', 14, 2).notNullable().defaultTo(0)
        table.string('billing_status', 24).notNullable().defaultTo('ready_to_invoice') // ready_to_invoice | invoiced | not_chargeable
        table.integer('invoice_id').unsigned().nullable()
        table.string('description', 255).nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.index(['project_id', 'transaction_type'])
        table.index(['billing_status', 'transaction_type'])
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('project_actuals')
    this.schema.dropTableIfExists('project_expenses')
    this.schema.dropTableIfExists('project_resource_bookings')
    this.schema.dropTableIfExists('project_contracts')
  }
}
