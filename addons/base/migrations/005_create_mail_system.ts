import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. SMTP & E-Posta Yapılandırması (Mail Settings)
    this.schema.createTable('mail_settings', (table) => {
      table.increments('id').primary()
      table.string('smtp_host', 255).nullable()
      table.integer('smtp_port').defaultTo(587)
      table.string('smtp_user', 255).nullable()
      table.string('smtp_password', 255).nullable()
      table.boolean('smtp_secure').defaultTo(false)
      table.string('from_email', 255).defaultTo('bilgi@atlas.erp')
      table.string('from_name', 255).defaultTo('Atlas ERP')

      // Otomatik Tetikleyiciler
      table.boolean('auto_email_invoice').defaultTo(true)
      table.boolean('auto_email_sale_order').defaultTo(true)
      table.boolean('auto_email_purchase_order').defaultTo(true)
      table.boolean('auto_email_helpdesk').defaultTo(true)
      table.boolean('auto_email_leaves').defaultTo(true)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 2. Giden E-Posta Günlüğü & Kuyruğu (Mail Logs)
    this.schema.createTable('mail_logs', (table) => {
      table.increments('id').primary()
      table.string('to_email', 255).notNullable()
      table.string('to_name', 255).nullable()
      table.string('subject', 255).notNullable()
      table.text('body_html').notNullable()
      table.string('event_type', 50).defaultTo('manual') // 'invoice.posted', 'sale.confirmed', 'purchase.sent', 'ticket.created', 'leave.approved', 'manual'
      table.string('entity_type', 50).nullable()
      table.integer('entity_id').unsigned().nullable()
      table.string('status', 30).defaultTo('sent') // 'sent', 'failed', 'mock_sent'
      table.text('error_message').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('mail_logs')
    this.schema.dropTableIfExists('mail_settings')
  }
}
