import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Ürün Nitelikleri (Renk, Beden, Malzeme vb.)
    this.schema.createTable('product_attributes', (table) => {
      table.increments('id').primary()
      table.string('name', 100).notNullable()
      table.integer('sequence').defaultTo(10)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 2. Nitelik Değerleri (Kırmızı, Mavi, S, M, L, XL vb.)
    this.schema.createTable('product_attribute_values', (table) => {
      table.increments('id').primary()
      table
        .integer('attribute_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('product_attributes')
        .onDelete('CASCADE')
      table.string('name', 100).notNullable()
      table.string('color_code', 30).nullable() // '#ef4444' gibi renk paleti
      table.integer('sequence').defaultTo(10)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 3. Ürün Varyantları (Kombinasyonlar & Varyant Başına Fiyat / Stok)
    this.schema.createTable('product_variants', (table) => {
      table.increments('id').primary()
      table
        .integer('product_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('CASCADE')
      table.string('combination_name', 150).notNullable() // 'Siyah / M'
      table.string('sku', 100).nullable().unique()
      table.string('barcode', 100).nullable()
      table.decimal('price_extra', 12, 2).defaultTo(0) // Ek satış fiyat farkı
      table.decimal('cost_extra', 12, 2).defaultTo(0) // Ek maliyet farkı
      table.decimal('on_hand', 12, 2).defaultTo(0) // Varyant depo stoğu
      table.boolean('is_active').defaultTo(true)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('product_variants')
    this.schema.dropTableIfExists('product_attribute_values')
    this.schema.dropTableIfExists('product_attributes')
  }
}
