import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected currenciesTable = 'res_currencies'
  protected ratesTable = 'res_currency_rates'

  async up() {
    this.schema.alterTable(this.currenciesTable, (table) => {
      table.integer('decimal_places').notNullable().defaultTo(2)
      table.string('position', 10).notNullable().defaultTo('after') // 'before' | 'after'
      table.decimal('inverse_rate', 16, 6).nullable()
    })

    this.schema.alterTable(this.ratesTable, (table) => {
      table.decimal('inverse_rate', 16, 6).nullable()
    })
  }

  async down() {
    this.schema.alterTable(this.ratesTable, (table) => {
      table.dropColumn('inverse_rate')
    })

    this.schema.alterTable(this.currenciesTable, (table) => {
      table.dropColumn('decimal_places')
      table.dropColumn('position')
      table.dropColumn('inverse_rate')
    })
  }
}
