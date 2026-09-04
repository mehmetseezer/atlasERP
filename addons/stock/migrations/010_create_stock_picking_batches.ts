import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Batch Picking tablosu oluşturulur ve stock_transfers'a batch_id eklenir.
 * SQLite ADD COLUMN destekler — alterTable yerine schema.table() kullanılır.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('stock_picking_batches', (table) => {
      table.increments('id').primary()
      table.string('name', 100).notNullable().unique()
      table.integer('warehouse_id').unsigned().nullable() // soft-ref: stock_locations
      table.integer('user_id').unsigned().nullable()
      table.string('picking_type', 50).notNullable() // 'delivery', 'receipt', 'internal'
      table.string('state', 30).notNullable().defaultTo('draft') // 'draft', 'in_progress', 'done', 'cancelled'
      table.date('scheduled_date').nullable()
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    this.schema.table('stock_transfers', (table) => {
      table.integer('batch_id').unsigned().nullable() // soft-ref: stock_picking_batches
    })
  }

  async down() {
    this.schema.table('stock_transfers', (table) => {
      table.dropColumn('batch_id')
    })
    this.schema.dropTableIfExists('stock_picking_batches')
  }
}
