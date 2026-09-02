import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('stock_lots', (table) => {
      table.date('removal_date').nullable() // Raftan çekilme tarihi
      table.date('use_date').nullable() // Son kullanım/tüketim önerilen tarih
    })

    this.schema.alterTable('stock_transfers', (table) => {
      table.integer('lot_id').unsigned().nullable()
      table.string('lot_name', 100).nullable()
    })

    this.schema.alterTable('stock_moves', (table) => {
      table.string('lot_name', 100).nullable()
    })
  }

  async down() {
    this.schema.alterTable('stock_moves', (table) => {
      table.dropColumn('lot_name')
    })

    this.schema.alterTable('stock_transfers', (table) => {
      table.dropColumn('lot_id')
      table.dropColumn('lot_name')
    })

    this.schema.alterTable('stock_lots', (table) => {
      table.dropColumn('removal_date')
      table.dropColumn('use_date')
    })
  }
}
