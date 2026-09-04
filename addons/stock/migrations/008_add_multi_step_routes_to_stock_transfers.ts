import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'stock_transfers'

  async up() {
    const hasStepType = await this.schema.hasColumn(this.tableName, 'step_type')
    if (!hasStepType) {
      this.schema.alterTable(this.tableName, (table) => {
        table.string('step_type', 20).notNullable().defaultTo('direct') // 'direct' | 'pick' | 'ship'
        table.integer('parent_transfer_id').nullable().references('id').inTable('stock_transfers').onDelete('SET NULL')
        table.integer('next_transfer_id').nullable().references('id').inTable('stock_transfers').onDelete('SET NULL')
      })
    }
  }

  async down() {
    const hasStepType = await this.schema.hasColumn(this.tableName, 'step_type')
    if (hasStepType) {
      this.schema.alterTable(this.tableName, (table) => {
        table.dropColumn('step_type')
        table.dropColumn('parent_transfer_id')
        table.dropColumn('next_transfer_id')
      })
    }
  }
}
