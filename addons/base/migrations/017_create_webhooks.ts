import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Migration 016: Webhook tabloları
 * Pazaryeri ve dış sistem bildirim motoru
 */
export default class extends BaseSchema {
  async up() {
    // Webhook tanımları
    this.schema.createTable('webhooks', (table) => {
      table.increments('id')
      table.integer('tenant_id').notNullable().defaultTo(0)
      table.string('name', 255).notNullable()
      table.string('url', 2048).notNullable()
      // JSON dizisi: ["invoice.created", "payment.received"]
      table.text('events').notNullable().defaultTo('[]')
      // HMAC-SHA256 imzalama secret'ı
      table.string('secret', 255).notNullable()
      table.boolean('is_active').notNullable().defaultTo(true)
      // Ardışık başarısız gönderim sayısı (5 olunca otomatik deaktif)
      table.integer('failure_count').notNullable().defaultTo(0)
      table.timestamp('last_triggered_at', { useTz: false }).nullable()
      table.timestamp('created_at', { useTz: false }).notNullable()
      table.timestamp('updated_at', { useTz: false }).notNullable()
    })

    // Gönderim geçmişi / audit log
    this.schema.createTable('webhook_deliveries', (table) => {
      table.increments('id')
      table.integer('webhook_id').notNullable()
      table.string('event', 100).notNullable()
      table.text('payload').notNullable()
      table.integer('status_code').nullable()
      table.text('response_body').nullable()
      table.boolean('success').notNullable().defaultTo(false)
      table.integer('attempt').notNullable().defaultTo(1)
      // ms cinsinden gönderim süresi
      table.integer('duration_ms').nullable()
      table.text('error_message').nullable()
      table.timestamp('delivered_at', { useTz: false }).notNullable()
    })
  }

  async down() {
    this.schema.dropTable('webhook_deliveries')
    this.schema.dropTable('webhooks')
  }
}
