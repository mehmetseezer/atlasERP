import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'project_tasks'

  async up() {
    const hasCol = await this.schema.hasColumn(this.tableName, 'is_milestone')
    if (!hasCol) {
      this.schema.alterTable(this.tableName, (table) => {
        table.boolean('is_milestone').notNullable().defaultTo(false)
      })
    }
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('is_milestone')
    })
  }
}

