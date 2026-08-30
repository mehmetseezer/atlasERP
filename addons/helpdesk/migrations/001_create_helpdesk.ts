import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Destek Aşamaları (Stages)
    this.schema.createTable('helpdesk_stages', (table) => {
      table.increments('id').primary()
      table.string('name', 50).notNullable()
      table.integer('sequence').defaultTo(10)
      table.boolean('is_close_stage').defaultTo(false)
      table.string('color', 30).defaultTo('blue')

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 2. Hizmet Seviyesi Anlaşması (SLA Politikaları)
    this.schema.createTable('helpdesk_slas', (table) => {
      table.increments('id').primary()
      table.string('name', 100).notNullable()
      table.string('priority', 20).defaultTo('medium') // 'low', 'medium', 'high', 'urgent'
      table.decimal('target_response_hours', 5, 1).defaultTo(4.0) // İlk yanıt hedefi (saat)
      table.decimal('target_resolve_hours', 5, 1).defaultTo(24.0) // Çözüm hedefi (saat)
      table.text('description').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 3. Destek Biletleri (Tickets)
    this.schema.createTable('helpdesk_tickets', (table) => {
      table.increments('id').primary()
      table.string('code', 50).notNullable().unique()
      table.string('title', 200).notNullable()
      table.text('description').nullable()
      table
        .integer('customer_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('contacts')
        .onDelete('SET NULL')
      table.string('customer_name', 100).nullable()
      table.string('customer_email', 100).nullable()
      table.string('customer_phone', 50).nullable()
      table.string('assigned_to', 100).nullable()
      table
        .integer('stage_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('helpdesk_stages')
        .onDelete('RESTRICT')
      table
        .integer('sla_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('helpdesk_slas')
        .onDelete('SET NULL')
      table.string('priority', 20).defaultTo('medium') // 'low', 'medium', 'high', 'urgent'
      table.timestamp('response_deadline').nullable()
      table.timestamp('resolve_deadline').nullable()
      table.timestamp('responded_at').nullable()
      table.timestamp('resolved_at').nullable()
      table.timestamp('closed_at').nullable()
      table.text('resolution_notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('helpdesk_tickets')
    this.schema.dropTableIfExists('helpdesk_slas')
    this.schema.dropTableIfExists('helpdesk_stages')
  }
}
