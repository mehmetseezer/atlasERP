import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'product_templates'

  async up() {
    const hasCol = await this.schema.hasColumn(this.tableName, 'image_url')
    if (!hasCol) {
      this.schema.alterTable(this.tableName, (table) => {
        table.string('image_url', 500).nullable()
      })
    }
  }

  async down() {
    const hasCol = await this.schema.hasColumn(this.tableName, 'image_url')
    if (hasCol) {
      this.schema.alterTable(this.tableName, (table) => {
        table.dropColumn('image_url')
      })
    }
  }
}
