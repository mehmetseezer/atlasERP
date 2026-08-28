import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'sales_orders'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      table.string('ref').notNullable().unique()
      table.integer('contact_id').unsigned().references('id').inTable('contacts').onDelete('RESTRICT')
      table.date('order_date').notNullable()
      table.enum('status', ['draft', 'sent', 'confirmed', 'done', 'cancelled']).defaultTo('draft')
      table.decimal('total_amount', 12, 2).defaultTo(0)
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
