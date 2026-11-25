import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'crm_leads'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').primary()
      table.string('name', 255).notNullable() // Fırsat Başlığı
      table
        .integer('contact_id')
        .nullable()
        .references('id')
        .inTable('contacts')
        .onDelete('SET NULL')
      table.string('partner_name', 255).nullable() // Müşteri / Şirket Adı
      table.string('email', 255).nullable()
      table.string('phone', 50).nullable()
      table.decimal('expected_revenue', 12, 2).notNullable().defaultTo(0)
      table.integer('probability').notNullable().defaultTo(20) // %20, %50, %80, %100
      table.string('stage', 50).notNullable().defaultTo('new') // new | qualified | proposition | won | lost
      table.string('closing_date', 20).nullable()
      table.integer('priority').notNullable().defaultTo(1) // 1 = Normal, 2 = Yüksek, 3 = Acil
      table.integer('sales_order_id').nullable() // soft-ref to sales_orders (no FK constraint - avoids migration ordering issues)
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
