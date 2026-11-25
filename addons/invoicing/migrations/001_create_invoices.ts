import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'invoices'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table.string('ref', 50).notNullable().unique() // INV-2026-0001 or BILL-2026-0001
      table.string('type', 20).notNullable().defaultTo('out_invoice') // out_invoice (Müşteri) | in_invoice (Tedarikçi)
      table
        .integer('contact_id')
        .notNullable()
        .references('id')
        .inTable('contacts')
        .onDelete('RESTRICT')
      table.string('invoice_date', 20).notNullable()
      table.string('due_date', 20).nullable()
      table.string('status', 20).notNullable().defaultTo('draft') // draft | posted | cancelled
      table.string('payment_state', 20).notNullable().defaultTo('not_paid') // not_paid | partial | paid
      table.string('source_document', 50).nullable() // SO-2026-0001 or PO-2026-0001
      table.decimal('untaxed_amount', 12, 2).notNullable().defaultTo(0)
      table.decimal('tax_amount', 12, 2).notNullable().defaultTo(0)
      table.decimal('total_amount', 12, 2).notNullable().defaultTo(0)
      table.decimal('amount_paid', 12, 2).notNullable().defaultTo(0)
      table.decimal('amount_residual', 12, 2).notNullable().defaultTo(0)
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
