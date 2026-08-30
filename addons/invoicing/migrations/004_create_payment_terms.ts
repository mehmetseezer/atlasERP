import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Vade & Ödeme Koşulları Ana Tablosu
    this.schema.createTable('payment_terms', (table) => {
      table.increments('id').primary()
      table.string('name', 100).notNullable()
      table.string('code', 50).nullable()
      table.text('description').nullable()
      table.boolean('is_active').defaultTo(true)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 2. Vade Satırları / Taksitlendirme Kuralları
    this.schema.createTable('payment_term_lines', (table) => {
      table.increments('id').primary()
      table
        .integer('payment_term_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('payment_terms')
        .onDelete('CASCADE')
      table.string('value_type', 20).defaultTo('percent') // 'percent', 'fixed', 'balance'
      table.decimal('value', 12, 2).defaultTo(100)
      table.integer('days').defaultTo(0) // Gün sayısı (0 = anında, 30 = 30 gün sonra)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 3. Faturalar Tablosuna Vade Planı İlişkisi
    this.schema.alterTable('invoices', (table) => {
      table
        .integer('payment_term_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('payment_terms')
        .onDelete('SET NULL')
    })

    // 4. Satış Siparişleri Tablosuna Vade Planı İlişkisi
    this.schema.alterTable('sales_orders', (table) => {
      table
        .integer('payment_term_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('payment_terms')
        .onDelete('SET NULL')
    })
  }

  async down() {
    this.schema.alterTable('sales_orders', (table) => {
      table.dropColumn('payment_term_id')
    })
    this.schema.alterTable('invoices', (table) => {
      table.dropColumn('payment_term_id')
    })
    this.schema.dropTableIfExists('payment_term_lines')
    this.schema.dropTableIfExists('payment_terms')
  }
}
