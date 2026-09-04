import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Ödeme koşulları (Payment Terms) tabloları oluşturulur ve invoices tablosuna
 * payment_term_id sütunu eklenir.
 *
 * Not: sales_orders tablosuna payment_term_id ekleme işlemi ayrı migration'da
 * yapılmaktadır (addons/sales/migrations/005_update_sales_order_status_check.ts)
 * çünkü sales addon'u invoicing'den sonra yükleniyor.
 */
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

    // 3. Faturalar Tablosuna Vade Planı İlişkisi (ADD COLUMN — invoices invoicing'de oluşur)
    this.schema.table('invoices', (table) => {
      table.integer('payment_term_id').unsigned().nullable()
    })
  }

  async down() {
    this.schema.table('invoices', (table) => {
      table.dropColumn('payment_term_id')
    })
    this.schema.dropTableIfExists('payment_term_lines')
    this.schema.dropTableIfExists('payment_terms')
  }
}
