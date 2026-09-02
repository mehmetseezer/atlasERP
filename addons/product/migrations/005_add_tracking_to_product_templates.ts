import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'product_templates'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.boolean('use_expiration_date').notNullable().defaultTo(false)
      table.integer('shelf_life_days').notNullable().defaultTo(0) // Raf ömrü (gün)
      table.integer('alert_days').notNullable().defaultTo(0) // SKT'den kaç gün önce uyarı verilsin
      table.integer('removal_days').notNullable().defaultTo(0) // SKT'den kaç gün önce raftan çekilsin
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('use_expiration_date')
      table.dropColumn('shelf_life_days')
      table.dropColumn('alert_days')
      table.dropColumn('removal_days')
    })
  }
}
