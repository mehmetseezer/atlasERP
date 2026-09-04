import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Stok transferlerine çok adımlı (multi-step) rota alanları eklenir.
 * SQLite ADD COLUMN destekler — alterTable yerine schema.table() kullanılır.
 * FK referansları (self-referential) soft-ref olarak tutulur.
 */
export default class extends BaseSchema {
  protected tableName = 'stock_transfers'

  async up() {
    const hasStepType = await this.schema.hasColumn(this.tableName, 'step_type')
    if (!hasStepType) {
      this.schema.table(this.tableName, (table) => {
        table.string('step_type', 20).notNullable().defaultTo('direct') // 'direct' | 'pick' | 'ship'
        table.integer('parent_transfer_id').nullable() // soft-ref: stock_transfers
        table.integer('next_transfer_id').nullable() // soft-ref: stock_transfers
      })
    }
  }

  async down() {
    const hasStepType = await this.schema.hasColumn(this.tableName, 'step_type')
    if (hasStepType) {
      this.schema.table(this.tableName, (table) => {
        table.dropColumn('step_type')
        table.dropColumn('parent_transfer_id')
        table.dropColumn('next_transfer_id')
      })
    }
  }
}
