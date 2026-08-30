import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Tekdüzen Hesap Planı (Chart of Accounts)
    this.schema.createTable('account_accounts', (table) => {
      table.increments('id').primary()
      table.string('code', 20).notNullable().unique() // '100', '102', '120', '320', '600'
      table.string('name', 150).notNullable()
      table.string('type', 30).notNullable().defaultTo('asset') // 'asset', 'liability', 'equity', 'income', 'expense'
      table.string('currency', 10).notNullable().defaultTo('TRY')
      table.boolean('reconcile').defaultTo(true)
      table.boolean('is_active').defaultTo(true)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 2. Yevmiye Fişleri Başlığı (Journal Entries)
    this.schema.createTable('account_journal_entries', (table) => {
      table.increments('id').primary()
      table.string('name', 50).notNullable().unique() // 'YEV-2026-0001'
      table.date('date').notNullable()
      table.string('journal_type', 30).notNullable().defaultTo('general') // 'general', 'sale', 'purchase', 'bank', 'cash'
      table.string('ref', 100).nullable() // Fatura/Dekont Ref No
      table.text('notes').nullable()
      table.string('status', 30).defaultTo('posted') // 'draft', 'posted', 'cancelled'

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 3. Yevmiye Fişi Satırları (Journal Items: Borç / Alacak Kayıtları)
    this.schema.createTable('account_journal_items', (table) => {
      table.increments('id').primary()
      table
        .integer('entry_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('account_journal_entries')
        .onDelete('CASCADE')
      table
        .integer('account_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('account_accounts')
        .onDelete('RESTRICT')
      table
        .integer('contact_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('contacts')
        .onDelete('SET NULL')
      table.string('name', 200).notNullable() // Açıklama
      table.decimal('debit', 14, 2).defaultTo(0) // Borç
      table.decimal('credit', 14, 2).defaultTo(0) // Alacak
      table.string('matching_number', 50).nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('account_journal_items')
    this.schema.dropTableIfExists('account_journal_entries')
    this.schema.dropTableIfExists('account_accounts')
  }
}
