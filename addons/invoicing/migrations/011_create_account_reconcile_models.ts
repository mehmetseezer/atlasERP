import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('account_reconcile_models', (table) => {
      table.increments('id').primary()
      table.string('name', 100).notNullable()
      table.string('rule_type', 50).notNullable() // 'invoice_matching', 'writeoff_rule'
      table.string('match_type', 50).notNullable() // 'exact', 'partner', 'ref', 'tolerance'
      table.decimal('tolerance_amount', 14, 2).defaultTo(0)
      table
        .integer('write_off_account_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('account_accounts')
        .onDelete('SET NULL')
      table.boolean('auto_validate').defaultTo(true)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('account_reconcile_models')
  }
}
