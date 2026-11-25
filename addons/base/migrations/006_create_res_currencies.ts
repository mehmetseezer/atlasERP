import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected currenciesTable = 'res_currencies'
  protected ratesTable = 'res_currency_rates'

  async up() {
    this.schema.createTable(this.currenciesTable, (table) => {
      table.increments('id').primary()
      table.string('code', 10).notNullable().unique() // TRY, USD, EUR, GBP
      table.string('name', 100).notNullable() // Türk Lirası, Amerikan Doları
      table.string('symbol', 10).notNullable().defaultTo('₺') // ₺, $, €, £
      table.decimal('rate', 16, 6).notNullable().defaultTo(1.0) // 1 birim baz döviz karşılığı
      table.decimal('rounding', 8, 4).notNullable().defaultTo(0.01)
      table.boolean('is_base').notNullable().defaultTo(false)
      table.boolean('is_active').notNullable().defaultTo(true)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    this.schema.createTable(this.ratesTable, (table) => {
      table.increments('id').primary()
      table
        .integer('currency_id')
        .unsigned()
        .references('id')
        .inTable(this.currenciesTable)
        .onDelete('CASCADE')
      table.date('date').notNullable() // YYYY-MM-DD
      table.decimal('forex_buying', 16, 6).nullable()
      table.decimal('forex_selling', 16, 6).nullable()
      table.decimal('banknote_buying', 16, 6).nullable()
      table.decimal('banknote_selling', 16, 6).nullable()
      table.decimal('rate', 16, 6).notNullable() // İşlemlerde kullanılan baz kur
      table.string('source', 50).notNullable().defaultTo('TCMB') // TCMB, MANUAL, ECB

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.unique(['currency_id', 'date'])
    })
  }

  async down() {
    this.schema.dropTableIfExists(this.ratesTable)
    this.schema.dropTableIfExists(this.currenciesTable)
  }
}
