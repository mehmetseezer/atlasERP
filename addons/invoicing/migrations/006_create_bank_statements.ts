import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Banka Ekstreleri Başlığı (Bank Statements)
    this.schema.createTable('bank_statements', (table) => {
      table.increments('id').primary()
      table.string('name', 100).notNullable() // 'GARANTI-TL-2026-08'
      table
        .integer('account_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('account_accounts')
        .onDelete('SET NULL')
      table.date('date').notNullable()
      table.decimal('starting_balance', 14, 2).defaultTo(0)
      table.decimal('ending_balance', 14, 2).defaultTo(0)
      table.string('status', 30).defaultTo('draft') // 'draft', 'posted'
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 2. Banka Ekstresi Satırları (Bank Statement Lines)
    this.schema.createTable('bank_statement_lines', (table) => {
      table.increments('id').primary()
      table
        .integer('statement_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('bank_statements')
        .onDelete('CASCADE')
      table.date('date').notNullable()
      table.string('payment_ref', 255).notNullable() // Açıklama / Dekont No
      table.string('partner_name', 255).nullable() // Karşı taraf adı
      table
        .integer('partner_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('contacts')
        .onDelete('SET NULL')
      table.decimal('amount', 14, 2).notNullable() // Pozitif: Gelen Para (+), Negatif: Giden Para (-)
      table
        .integer('invoice_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('invoices')
        .onDelete('SET NULL')
      table
        .integer('journal_entry_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('account_journal_entries')
        .onDelete('SET NULL')
      table.boolean('is_reconciled').defaultTo(false)
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('bank_statement_lines')
    this.schema.dropTableIfExists('bank_statements')
  }
}
