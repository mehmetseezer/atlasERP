import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    if (!(await this.schema.hasTable('account_fiscal_periods'))) {
      this.schema.createTable('account_fiscal_periods', (table) => {
        table.increments('id').notNullable()
        table.integer('company_id').unsigned().notNullable().defaultTo(1)
        table.integer('fiscal_year').notNullable()
        table.integer('period_number').notNullable()
        table.string('name', 64).notNullable()
        table.string('start_date', 16).notNullable()
        table.string('end_date', 16).notNullable()
        table.string('status', 20).notNullable().defaultTo('open') // open | on_hold | closed
        table.string('locked_by', 120).nullable()
        table.timestamp('locked_at').nullable()
        table.text('notes').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.unique(['company_id', 'fiscal_year', 'period_number'])
        table.index(['company_id', 'fiscal_year', 'status'])
      })
    }

    if (!(await this.schema.hasTable('invoicing_settings'))) {
      this.schema.createTable('invoicing_settings', (table) => {
        table.increments('id').notNullable()
        table.integer('company_id').unsigned().notNullable().unique()
        table.decimal('default_tax_rate', 6, 2).notNullable().defaultTo(20.0)
        table.integer('payment_terms_days').notNullable().defaultTo(30)
        table.boolean('auto_post_journal').notNullable().defaultTo(true)
        table.boolean('enforce_fiscal_lock').notNullable().defaultTo(true)
        table.string('lock_date', 16).nullable()
        table.string('einvoice_scenario', 32).notNullable().defaultTo('TICARIFATURA')
        table.decimal('bank_reconcile_tolerance', 10, 2).notNullable().defaultTo(0.5)
        table.string('invoice_prefix', 16).notNullable().defaultTo('INV')
        table.string('bill_prefix', 16).notNullable().defaultTo('BILL')
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('invoicing_settings')
    this.schema.dropTableIfExists('account_fiscal_periods')
  }
}
