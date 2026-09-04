import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('sale_subscriptions', (table) => {
      table.increments('id').primary()
      table.string('code', 50).notNullable().unique()
      table
        .integer('customer_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('contacts')
        .onDelete('RESTRICT')
      table.string('plan_name', 100).notNullable()
      table.string('recurring_interval', 20).notNullable() // 'month', 'year'
      table.decimal('recurring_amount', 14, 2).notNullable().defaultTo(0)
      table.date('current_period_start').notNullable()
      table.date('current_period_end').notNullable()
      table.date('next_invoice_date').notNullable()
      table.string('status', 30).notNullable().defaultTo('draft') // 'draft', 'active', 'paused', 'closed'
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    this.schema.createTable('sale_subscription_lines', (table) => {
      table.increments('id').primary()
      table
        .integer('subscription_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('sale_subscriptions')
        .onDelete('CASCADE')
      table
        .integer('product_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('RESTRICT')
      table.decimal('qty', 12, 2).notNullable().defaultTo(1)
      table.decimal('unit_price', 14, 2).notNullable().defaultTo(0)
      table.decimal('subtotal', 14, 2).notNullable().defaultTo(0)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('sale_subscription_lines')
    this.schema.dropTableIfExists('sale_subscriptions')
  }
}
