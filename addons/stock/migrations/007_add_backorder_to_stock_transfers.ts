import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Stok transferlerine backorder ilişkisi eklenir.
 * SQLite ADD COLUMN destekler — alterTable yerine schema.table() kullanılır.
 * FK referansı (self-referential) soft-ref olarak tutulur.
 */
export default class extends BaseSchema {
  protected tableName = 'stock_transfers'

  async up() {
    this.schema.table(this.tableName, (table) => {
      table.integer('backorder_id').unsigned().nullable() // soft-ref: stock_transfers
    })
  }

  async down() {
    this.schema.table(this.tableName, (table) => {
      table.dropColumn('backorder_id')
    })
  }
}
