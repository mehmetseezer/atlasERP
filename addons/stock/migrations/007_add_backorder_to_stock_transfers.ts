import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'stock_transfers'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table
        .integer('backorder_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('stock_transfers')
        .onDelete('SET NULL')
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('backorder_id')
    })
  }
}
