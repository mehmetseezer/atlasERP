import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Proje görevlerine milestone alanı eklenir.
 * SQLite ADD COLUMN destekler — alterTable yerine schema.table() kullanılır.
 */
export default class extends BaseSchema {
  protected tableName = 'project_tasks'

  async up() {
    const hasCol = await this.schema.hasColumn(this.tableName, 'is_milestone')
    if (!hasCol) {
      this.schema.table(this.tableName, (table) => {
        table.boolean('is_milestone').notNullable().defaultTo(false)
      })
    }
  }

  async down() {
    this.schema.table(this.tableName, (table) => {
      table.dropColumn('is_milestone')
    })
  }
}
