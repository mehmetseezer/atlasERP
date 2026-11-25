import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('dms_documents', (table) => {
      table.increments('id').primary()
      table.string('name', 255).notNullable()
      table.string('file_path', 500).nullable()
      table.string('file_type', 50).defaultTo('pdf') // 'pdf', 'image', 'xml', 'doc'
      table.integer('file_size').defaultTo(0) // bytes
      table.string('category', 50).defaultTo('finance') // 'finance', 'purchase', 'hr', 'general'

      // OCR & Akıllı Ayrıştırma Alanları (Extracted Fields)
      table.string('extracted_ref', 100).nullable()
      table.string('extracted_date', 30).nullable()
      table.string('extracted_supplier_name', 255).nullable()
      table.string('extracted_tax_id', 50).nullable()
      table.decimal('extracted_untaxed_amount', 12, 2).defaultTo(0)
      table.decimal('extracted_tax_amount', 12, 2).defaultTo(0)
      table.decimal('extracted_total_amount', 12, 2).defaultTo(0)
      table.json('extracted_lines').nullable()
      table.text('raw_text').nullable()

      // Süreç Durumu
      table.string('status', 50).defaultTo('draft') // 'draft', 'extracted', 'converted_to_bill'
      table
        .integer('converted_invoice_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('invoices')
        .onDelete('SET NULL')

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('dms_documents')
  }
}
