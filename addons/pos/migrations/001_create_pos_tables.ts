import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Kasa Oturumları / Vardiyalar (POS Sessions)
    this.schema.createTable('pos_sessions', (table) => {
      table.increments('id').primary()
      table.string('name', 50).notNullable().unique() // 'POS/2026/0001'
      table.string('cashier_name', 100).notNullable().defaultTo('Kasiyer')
      table.float('opening_cash').notNullable().defaultTo(0)
      table.float('closing_cash').notNullable().defaultTo(0)
      table.float('total_sales').notNullable().defaultTo(0)
      table.string('status', 30).notNullable().defaultTo('opened') // 'opened', 'closed'
      table.timestamp('opened_at').notNullable()
      table.timestamp('closed_at').nullable()
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 2. Kasa Satış Fişleri (POS Orders)
    this.schema.createTable('pos_orders', (table) => {
      table.increments('id').primary()
      table.string('ref', 50).notNullable().unique() // 'POS-ORD-2026-0001'
      table
        .integer('session_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('pos_sessions')
        .onDelete('CASCADE')
      table
        .integer('contact_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('contacts')
        .onDelete('SET NULL')
      table.float('total_amount').notNullable().defaultTo(0)
      table.string('payment_method', 30).notNullable().defaultTo('cash') // 'cash', 'credit_card', 'split'
      table.float('amount_tendered').notNullable().defaultTo(0)
      table.float('amount_change').notNullable().defaultTo(0)
      table.string('status', 30).notNullable().defaultTo('paid') // 'paid', 'cancelled'
      table.date('order_date').notNullable()
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 3. Kasa Satış Kalemleri (POS Order Lines)
    this.schema.createTable('pos_order_lines', (table) => {
      table.increments('id').primary()
      table
        .integer('order_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('pos_orders')
        .onDelete('CASCADE')
      table
        .integer('product_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('SET NULL')
      table.string('product_name', 200).notNullable()
      table.float('qty').notNullable().defaultTo(1)
      table.float('unit_price').notNullable().defaultTo(0)
      table.float('tax_rate').notNullable().defaultTo(20)
      table.float('tax_amount').notNullable().defaultTo(0)
      table.float('subtotal').notNullable().defaultTo(0)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('pos_order_lines')
    this.schema.dropTableIfExists('pos_orders')
    this.schema.dropTableIfExists('pos_sessions')
  }
}
