import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // Otomatik İkmal Kuralları (Min-Max Stok Seviyeleri)
    this.schema.createTable('stock_orderpoints', (table) => {
      table.increments('id').primary()
      table
        .integer('product_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('CASCADE')
      table
        .integer('location_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('stock_locations')
        .onDelete('SET NULL')
      table.decimal('min_qty', 12, 2).defaultTo(10) // Tetikleme eşiği
      table.decimal('max_qty', 12, 2).defaultTo(50) // Hedeflenen tavan stok
      table.decimal('qty_multiple', 12, 2).defaultTo(1) // Paket katları
      table.integer('lead_days').defaultTo(3) // Tedarikçi teslim süresi (gün)
      table.boolean('auto_trigger').defaultTo(true)
      table.integer('supplier_id').unsigned().nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('stock_orderpoints')
  }
}
