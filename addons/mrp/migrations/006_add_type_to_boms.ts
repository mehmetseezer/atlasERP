import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'boms'

  async up() {
    const hasCol = await this.schema.hasColumn(this.tableName, 'type')
    if (!hasCol) {
      this.schema.alterTable(this.tableName, (table) => {
        table.string('type', 20).notNullable().defaultTo('normal') // 'normal' | 'kit' | 'phantom'
      })
    }
  }

  async down() {
    const hasCol = await this.schema.hasColumn(this.tableName, 'type')
    if (hasCol) {
      this.schema.alterTable(this.tableName, (table) => {
        table.dropColumn('type')
      })
    }
  }
}
