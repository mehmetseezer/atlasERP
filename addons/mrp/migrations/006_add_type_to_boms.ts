import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Reçetelere (BOM) tip alanı eklenir.
 * SQLite ADD COLUMN destekler — alterTable yerine schema.table() kullanılır.
 */
export default class extends BaseSchema {
  protected tableName = 'boms'

  async up() {
    const hasCol = await this.schema.hasColumn(this.tableName, 'type')
    if (!hasCol) {
      this.schema.table(this.tableName, (table) => {
        table.string('type', 20).notNullable().defaultTo('normal') // 'normal' | 'kit' | 'phantom'
      })
    }
  }

  async down() {
    const hasCol = await this.schema.hasColumn(this.tableName, 'type')
    if (hasCol) {
      this.schema.table(this.tableName, (table) => {
        table.dropColumn('type')
      })
    }
  }
}
