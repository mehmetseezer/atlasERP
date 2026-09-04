import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Para birimi tablosuna ek alanlar eklenir.
 * SQLite ADD COLUMN destekler — alterTable yerine schema.table() kullanılır.
 */
export default class extends BaseSchema {
  protected currenciesTable = 'res_currencies'
  protected ratesTable = 'res_currency_rates'

  async up() {
    this.schema.table(this.currenciesTable, (table) => {
      table.integer('decimal_places').notNullable().defaultTo(2)
      table.string('position', 10).notNullable().defaultTo('after') // 'before' | 'after'
      table.decimal('inverse_rate', 16, 6).nullable()
    })

    this.schema.table(this.ratesTable, (table) => {
      table.decimal('inverse_rate', 16, 6).nullable()
    })
  }

  async down() {
    this.schema.table(this.ratesTable, (table) => {
      table.dropColumn('inverse_rate')
    })

    this.schema.table(this.currenciesTable, (table) => {
      table.dropColumn('decimal_places')
      table.dropColumn('position')
      table.dropColumn('inverse_rate')
    })
  }
}
