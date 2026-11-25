import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Migration 015: API Anahtarları tablosu
 * Dış entegrasyon ve pazaryeri bağlantıları için API key yönetimi
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('api_keys', (table) => {
      table.increments('id')
      table.string('uuid', 36).notNullable().unique()
      table.integer('tenant_id').notNullable().defaultTo(0)
      table.integer('user_id').nullable()
      table.string('name', 255).notNullable()
      // Sadece SHA-256 hash'i sakla, plaintext asla
      table.string('key_hash', 64).notNullable().unique()
      // İlk 8 karakter — görüntüleme için (atlas_ab12...)
      table.string('key_prefix', 16).notNullable()
      // JSON dizisi: ["sales:read", "invoicing:write"]
      table.text('scopes').notNullable().defaultTo('[]')
      table.integer('rate_limit_per_minute').notNullable().defaultTo(60)
      table.boolean('is_active').notNullable().defaultTo(true)
      table.timestamp('last_used_at', { useTz: false }).nullable()
      table.timestamp('expires_at', { useTz: false }).nullable()
      table.timestamp('created_at', { useTz: false }).notNullable()
      table.timestamp('updated_at', { useTz: false }).notNullable()
    })
  }

  async down() {
    this.schema.dropTable('api_keys')
  }
}
