import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'product_templates'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table.string('name').notNullable()
      table.string('internal_ref')
      table.text('description')
      table.decimal('price', 12, 2).defaultTo(0)
      table.decimal('cost', 12, 2).defaultTo(0)
      table.integer('category_id').unsigned().nullable() // soft-ref: product_categories
      table.string('status').defaultTo('draft').notNullable()
      table.string('barcode')

      // Ürün Tipi ve Satın Alma / Satış Bayrakları (Odoo product.type)
      table.string('type', 50).notNullable().defaultTo('storable') // 'storable', 'consumable', 'service'
      table.boolean('can_be_sold').defaultTo(true)
      table.boolean('can_be_purchased').defaultTo(false)

      // Stok Takip Tipi (Odoo tracking)
      table.string('tracking_type', 30).notNullable().defaultTo('none') // 'none', 'lot', 'serial'

      // Son Kullanma Tarihi (SKT) Takibi
      table.boolean('use_expiration_date').notNullable().defaultTo(false)
      table.integer('shelf_life_days').notNullable().defaultTo(0) // Raf ömrü (gün)
      table.integer('alert_days').notNullable().defaultTo(0) // SKT'den kaç gün önce uyarı
      table.integer('removal_days').notNullable().defaultTo(0) // SKT'den kaç gün önce raftan çekilsin

      table.timestamps(true, true)
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
