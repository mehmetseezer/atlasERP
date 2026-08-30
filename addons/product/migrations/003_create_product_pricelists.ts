import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Fiyat Listeleri Ana Tablosu
    this.schema.createTable('product_pricelists', (table) => {
      table.increments('id').primary()
      table.string('name', 100).notNullable()
      table.string('code', 50).nullable().unique()
      table.string('currency', 10).notNullable().defaultTo('TRY')
      table.string('discount_policy', 30).defaultTo('with_discount')
      table.boolean('is_active').defaultTo(true)
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 2. Fiyat Listesi Kuralları ve Kademeli İskonto Kalemleri
    this.schema.createTable('pricelist_items', (table) => {
      table.increments('id').primary()
      table
        .integer('pricelist_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('product_pricelists')
        .onDelete('CASCADE')
      table.integer('product_id').unsigned().nullable()
      table.integer('category_id').unsigned().nullable()
      table.integer('min_quantity').defaultTo(1)
      table.string('compute_price', 20).defaultTo('percentage') // 'fixed' veya 'percentage'
      table.decimal('fixed_price', 12, 2).defaultTo(0)
      table.decimal('percent_discount', 5, 2).defaultTo(0)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 3. Carilere (Contacts) Fiyat Listesi İlişkisi
    this.schema.alterTable('contacts', (table) => {
      table.integer('pricelist_id').unsigned().nullable()
    })
  }

  async down() {
    this.schema.alterTable('contacts', (table) => {
      table.dropColumn('pricelist_id')
    })
    this.schema.dropTableIfExists('pricelist_items')
    this.schema.dropTableIfExists('product_pricelists')
  }
}
