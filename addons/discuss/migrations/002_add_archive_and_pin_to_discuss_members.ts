import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'discuss_members'

  async up() {
    const hasArchived = await this.schema.hasColumn(this.tableName, 'is_archived')
    const hasPinned = await this.schema.hasColumn(this.tableName, 'is_pinned')
    if (!hasArchived || !hasPinned) {
      this.schema.alterTable(this.tableName, (table) => {
        if (!hasArchived) table.boolean('is_archived').notNullable().defaultTo(false)
        if (!hasPinned) table.boolean('is_pinned').notNullable().defaultTo(false)
      })
    }
  }

  async down() {
    const hasArchived = await this.schema.hasColumn(this.tableName, 'is_archived')
    const hasPinned = await this.schema.hasColumn(this.tableName, 'is_pinned')
    if (hasArchived || hasPinned) {
      this.schema.alterTable(this.tableName, (table) => {
        if (hasArchived) table.dropColumn('is_archived')
        if (hasPinned) table.dropColumn('is_pinned')
      })
    }
  }
}
