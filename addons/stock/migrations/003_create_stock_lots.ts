import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Lot ve Seri Numarası Tablosu
    this.schema.createTable('stock_lots', (table) => {
      table.increments('id').primary()
      table.string('name', 100).notNullable().index()
      table
        .integer('product_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('CASCADE')
      table.date('expiration_date').nullable().index()
      table.date('alert_date').nullable()
      table.decimal('on_hand', 12, 2).defaultTo(0)
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 2. Ürün Şablonuna İzlenebilirlik Türü (none, lot, serial)
    this.schema.alterTable('product_templates', (table) => {
      table.string('tracking_type', 20).defaultTo('none')
    })

    // 3. Stok Hareketlerine Lot / Seri No İlişkisi
    this.schema.alterTable('stock_moves', (table) => {
      table.integer('lot_id').unsigned().nullable()
    })
  }

  async down() {
    this.schema.alterTable('stock_moves', (table) => {
      table.dropColumn('lot_id')
    })
    this.schema.alterTable('product_templates', (table) => {
      table.dropColumn('tracking_type')
    })
    this.schema.dropTableIfExists('stock_lots')
  }
}
