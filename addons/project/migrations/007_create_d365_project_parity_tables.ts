import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    if (!(await this.schema.hasTable('project_material_usages'))) {
      this.schema.createTable('project_material_usages', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().defaultTo(1).index()
        table
          .integer('project_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('projects')
          .onDelete('CASCADE')
        table
          .integer('task_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('project_tasks')
          .onDelete('SET NULL')
        table.integer('product_id').unsigned().nullable()
        table.integer('employee_id').unsigned().nullable()
        table.string('item_name', 200).notNullable()
        table.decimal('quantity', 12, 2).notNullable().defaultTo(1)
        table.decimal('unit_cost', 14, 2).notNullable().defaultTo(0)
        table.decimal('unit_price', 14, 2).notNullable().defaultTo(0)
        table.decimal('total_cost', 14, 2).notNullable().defaultTo(0)
        table.decimal('total_sales', 14, 2).notNullable().defaultTo(0)
        table.string('usage_date', 20).notNullable()
        table.string('approval_status', 30).notNullable().defaultTo('submitted')
        table.text('notes').nullable()
        table.timestamp('created_at')
        table.timestamp('updated_at')
      })
    }

    if (!(await this.schema.hasTable('project_subcontracts'))) {
      this.schema.createTable('project_subcontracts', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().defaultTo(1).index()
        table.string('code', 50).notNullable().unique()
        table.string('title', 200).notNullable()
        table
          .integer('project_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('projects')
          .onDelete('CASCADE')
        table.integer('vendor_id').unsigned().nullable()
        table.string('contract_type', 40).notNullable().defaultTo('time_and_material')
        table.decimal('contract_value', 14, 2).notNullable().defaultTo(0)
        table.decimal('spent_amount', 14, 2).notNullable().defaultTo(0)
        table.string('start_date', 20).nullable()
        table.string('end_date', 20).nullable()
        table.string('status', 30).notNullable().defaultTo('active')
        table.text('notes').nullable()
        table.timestamp('created_at')
        table.timestamp('updated_at')
      })
    }

    if (!(await this.schema.hasTable('project_resource_requests'))) {
      this.schema.createTable('project_resource_requests', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().defaultTo(1).index()
        table.string('code', 50).notNullable()
        table
          .integer('project_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('projects')
          .onDelete('CASCADE')
        table.string('role_name', 120).notNullable()
        table.string('required_skills', 255).nullable()
        table.decimal('requested_hours', 10, 2).notNullable().defaultTo(40)
        table.string('start_date', 20).notNullable()
        table.string('end_date', 20).notNullable()
        table.string('priority', 20).notNullable().defaultTo('normal')
        table.string('status', 30).notNullable().defaultTo('submitted')
        table.integer('requested_by_id').unsigned().nullable()
        table.integer('assigned_employee_id').unsigned().nullable()
        table.text('notes').nullable()
        table.timestamp('created_at')
        table.timestamp('updated_at')
      })
    }

    if (!(await this.schema.hasTable('project_quotes'))) {
      this.schema.createTable('project_quotes', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().defaultTo(1).index()
        table.string('code', 50).notNullable().unique()
        table.string('title', 200).notNullable()
        table.integer('customer_id').unsigned().nullable()
        table
          .integer('project_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('projects')
          .onDelete('SET NULL')
        table.string('billing_method', 40).notNullable().defaultTo('time_and_material')
        table.decimal('estimated_cost', 14, 2).notNullable().defaultTo(0)
        table.decimal('quoted_amount', 14, 2).notNullable().defaultTo(0)
        table.decimal('expected_margin_pct', 6, 2).notNullable().defaultTo(0)
        table.string('valid_until', 20).nullable()
        table.string('status', 30).notNullable().defaultTo('draft')
        table.integer('converted_contract_id').unsigned().nullable()
        table.text('notes').nullable()
        table.timestamp('created_at')
        table.timestamp('updated_at')
      })
    }

    if (!(await this.schema.hasTable('project_proforma_invoices'))) {
      this.schema.createTable('project_proforma_invoices', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().defaultTo(1).index()
        table.string('code', 50).notNullable().unique()
        table
          .integer('project_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('projects')
          .onDelete('CASCADE')
        table.integer('contract_id').unsigned().nullable()
        table.integer('customer_id').unsigned().nullable()
        table.string('invoice_date', 20).notNullable()
        table.string('due_date', 20).nullable()
        table.decimal('subtotal_amount', 14, 2).notNullable().defaultTo(0)
        table.decimal('tax_amount', 14, 2).notNullable().defaultTo(0)
        table.decimal('total_amount', 14, 2).notNullable().defaultTo(0)
        table.string('status', 30).notNullable().defaultTo('draft')
        table.text('notes').nullable()
        table.timestamp('created_at')
        table.timestamp('updated_at')
      })
    }

    if (!(await this.schema.hasTable('project_price_roles'))) {
      this.schema.createTable('project_price_roles', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().defaultTo(1).index()
        table.string('role_name', 120).notNullable()
        table.string('category', 30).notNullable().defaultTo('role')
        table.decimal('cost_rate', 12, 2).notNullable().defaultTo(0)
        table.decimal('sales_rate', 12, 2).notNullable().defaultTo(0)
        table.string('currency', 10).notNullable().defaultTo('TRY')
        table.boolean('is_active').notNullable().defaultTo(true)
        table.timestamp('created_at')
        table.timestamp('updated_at')
      })
    }

    if (await this.schema.hasTable('project_actuals')) {
      const hasBillingType = await this.schema.hasColumn('project_actuals', 'billing_type')
      const hasProformaId = await this.schema.hasColumn('project_actuals', 'proforma_invoice_id')
      if (!hasBillingType || !hasProformaId) {
        this.schema.alterTable('project_actuals', (table) => {
          if (!hasBillingType) {
            table.string('billing_type', 30).notNullable().defaultTo('chargeable')
          }
          if (!hasProformaId) {
            table.integer('proforma_invoice_id').unsigned().nullable()
          }
        })
      }
    }
  }

  async down() {
    this.schema.dropTableIfExists('project_price_roles')
    this.schema.dropTableIfExists('project_proforma_invoices')
    this.schema.dropTableIfExists('project_quotes')
    this.schema.dropTableIfExists('project_resource_requests')
    this.schema.dropTableIfExists('project_subcontracts')
    this.schema.dropTableIfExists('project_material_usages')
  }
}
