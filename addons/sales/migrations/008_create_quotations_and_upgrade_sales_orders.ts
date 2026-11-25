import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Create quotations table
    if (!(await this.schema.hasTable('quotations'))) {
      this.schema.createTable('quotations', (table) => {
        table.increments('id').notNullable()
        table.string('name', 64).notNullable()
        table
          .integer('company_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('companies')
          .onDelete('CASCADE')
        table
          .integer('partner_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('partners')
          .onDelete('RESTRICT')
        table
          .integer('invoice_address_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('partner_addresses')
          .onDelete('SET NULL')
        table
          .integer('delivery_address_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('partner_addresses')
          .onDelete('SET NULL')
        table
          .integer('sales_order_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('sales_orders')
          .onDelete('SET NULL')
        table.string('state', 32).notNullable().defaultTo('draft')
        table.date('validity_date').nullable()
        table
          .integer('currency_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('res_currencies')
          .onDelete('RESTRICT')
        table.decimal('amount_untaxed', 15, 2).notNullable().defaultTo(0.0)
        table.decimal('amount_tax', 15, 2).notNullable().defaultTo(0.0)
        table.decimal('amount_total', 15, 2).notNullable().defaultTo(0.0)
        table.decimal('quotation_currency_rate', 16, 6).nullable()
        table.date('quotation_currency_rate_date').nullable()
        table.string('quotation_currency_rate_source', 32).nullable()
        table.integer('version').notNullable().defaultTo(1)
        table.text('notes').nullable()
        table.text('terms_and_conditions').nullable()

        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.unique(['company_id', 'name'])
      })
    }

    // 2. Create quotation_lines table
    if (!(await this.schema.hasTable('quotation_lines'))) {
      this.schema.createTable('quotation_lines', (table) => {
        table.increments('id').notNullable()
        table
          .integer('quotation_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('quotations')
          .onDelete('CASCADE')
        table.integer('sequence').notNullable().defaultTo(10)
        table
          .integer('product_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('RESTRICT')
        table.string('product_code', 64).notNullable().defaultTo('')
        table.text('name').notNullable()
        table.decimal('quantity', 12, 4).notNullable().defaultTo(1.0)
        table
          .integer('uom_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('uom_uoms')
          .onDelete('RESTRICT')
        table.string('uom_name', 32).notNullable().defaultTo('Birim')
        table.decimal('unit_price', 15, 4).notNullable().defaultTo(0.0)
        table.string('discount_type', 16).notNullable().defaultTo('percentage')
        table.decimal('discount_value', 5, 2).notNullable().defaultTo(0.0)
        table
          .integer('tax_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('account_taxes')
          .onDelete('SET NULL')
        table.string('tax_name', 64).nullable()
        table.decimal('tax_rate', 5, 2).notNullable().defaultTo(0.0)
        table.decimal('price_subtotal', 15, 2).notNullable().defaultTo(0.0)
        table.decimal('price_tax', 15, 2).notNullable().defaultTo(0.0)
        table.decimal('price_total', 15, 2).notNullable().defaultTo(0.0)

        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.unique(['quotation_id', 'sequence'])
      })
    }

    // 3. Upgrade sales_orders table
    this.schema.table('sales_orders', (table) => {
      table.string('name', 64).nullable()
      table
        .integer('company_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('companies')
        .onDelete('CASCADE')
      table
        .integer('partner_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('partners')
        .onDelete('RESTRICT')
      table
        .integer('invoice_address_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('partner_addresses')
        .onDelete('SET NULL')
      table
        .integer('delivery_address_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('partner_addresses')
        .onDelete('SET NULL')
      table
        .integer('quotation_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('quotations')
        .onDelete('SET NULL')
      table
        .integer('pricelist_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('product_pricelists')
        .onDelete('SET NULL')
      table
        .integer('company_currency_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('res_currencies')
        .onDelete('RESTRICT')
      table.decimal('company_currency_rate', 16, 6).nullable().defaultTo(1.0)
      table.date('currency_rate_date').nullable()
      table.string('currency_rate_source', 32).nullable()
      table.string('state', 32).nullable().defaultTo('draft')
      table.timestamp('date_order').nullable()
      table.date('validity_date').nullable()
      table.decimal('amount_untaxed', 15, 2).nullable().defaultTo(0.0)
      table.decimal('amount_tax', 15, 2).nullable().defaultTo(0.0)
      table.decimal('amount_total', 15, 2).nullable().defaultTo(0.0)
      table.integer('version').notNullable().defaultTo(1)
      table.text('terms_and_conditions').nullable()
    })

    // 4. Upgrade sales_order_lines table
    this.schema.table('sales_order_lines', (table) => {
      table
        .integer('order_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('sales_orders')
        .onDelete('CASCADE')
      table.integer('sequence').nullable().defaultTo(10)
      table.string('product_code', 64).nullable().defaultTo('')
      table.text('name').nullable()
      table.decimal('quantity', 12, 4).nullable().defaultTo(1.0)
      table
        .integer('uom_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('uom_uoms')
        .onDelete('RESTRICT')
      table.string('uom_name', 32).nullable().defaultTo('Birim')
      table.string('discount_type', 16).nullable().defaultTo('percentage')
      table.decimal('discount_value', 5, 2).nullable().defaultTo(0.0)
      table
        .integer('tax_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('account_taxes')
        .onDelete('SET NULL')
      table.string('tax_name', 64).nullable()
      table.decimal('tax_rate', 5, 2).nullable().defaultTo(0.0)
      table.decimal('price_subtotal', 15, 2).nullable().defaultTo(0.0)
      table.decimal('price_tax', 15, 2).nullable().defaultTo(0.0)
      table.decimal('price_total', 15, 2).nullable().defaultTo(0.0)
    })
  }

  async down() {
    this.schema.dropTableIfExists('quotation_lines')
    this.schema.dropTableIfExists('quotations')
  }
}
