import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Enterprise PIM & PLM Governance Schema:
 * - product_revisions: Engineering Change Management (Dynamics 365 ECM) with immutable snapshots
 * - product_relations: Alternative, Substitute, Accessory, Spare Part, and Kit/Bundle components
 * - product_channels: Akeneo PIM multi-channel publication & visibility
 * - product_lifecycle_logs: Immutable PLM lifecycle approval & state transition log
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('product_revisions', (table) => {
      table.increments('id').primary()
      table
        .integer('product_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('CASCADE')
        .index()
      table.string('revision_code', 30).notNullable() // Rev A, Rev B, v1.0
      table.string('summary', 200).notNullable()
      table.text('change_reason').nullable()
      table.string('status', 24).notNullable().defaultTo('draft') // draft | approved | effective | superseded
      table.string('effective_from', 20).nullable()
      table.string('effective_to', 20).nullable()
      table.text('snapshot_json').nullable()
      table.string('created_by_name', 120).nullable()
      table.string('approved_by_name', 120).nullable()
      table.timestamp('approved_at').nullable()
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    this.schema.createTable('product_relations', (table) => {
      table.increments('id').primary()
      table
        .integer('product_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('CASCADE')
        .index()
      table
        .integer('related_product_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('CASCADE')
        .index()
      table.string('relation_type', 32).notNullable().defaultTo('alternative')
      table.decimal('quantity', 12, 2).notNullable().defaultTo(1)
      table.boolean('is_optional').notNullable().defaultTo(false)
      table.string('notes', 255).nullable()
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
      table.unique(['product_id', 'related_product_id', 'relation_type'])
    })

    this.schema.createTable('product_channels', (table) => {
      table.increments('id').primary()
      table
        .integer('product_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('CASCADE')
        .index()
      table.string('channel_code', 32).notNullable() // erp | b2b_portal | ecommerce | pos | marketplace
      table.boolean('is_published').notNullable().defaultTo(true)
      table.string('channel_title', 200).nullable()
      table.decimal('channel_price', 14, 2).nullable()
      table.timestamp('published_at').nullable()
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
      table.unique(['product_id', 'channel_code'])
    })

    this.schema.createTable('product_lifecycle_logs', (table) => {
      table.increments('id').primary()
      table
        .integer('product_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('CASCADE')
        .index()
      table.string('from_stage', 30).notNullable()
      table.string('to_stage', 30).notNullable()
      table.text('reason').nullable()
      table.string('actor_name', 120).nullable()
      table.timestamp('created_at').notNullable()
    })

    this.defer(async (db) => {
      await db.rawQuery(
        'CREATE INDEX IF NOT EXISTS idx_product_templates_sku ON product_templates (internal_ref)'
      )
      await db.rawQuery(
        'CREATE INDEX IF NOT EXISTS idx_product_templates_barcode ON product_templates (barcode)'
      )
      await db.rawQuery(
        'CREATE INDEX IF NOT EXISTS idx_product_templates_lifecycle ON product_templates (lifecycle_stage)'
      )
    })
  }

  async down() {
    this.schema.dropTable('product_lifecycle_logs')
    this.schema.dropTable('product_channels')
    this.schema.dropTable('product_relations')
    this.schema.dropTable('product_revisions')
  }
}
