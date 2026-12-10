import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Greenfield Migration 002 — Enterprise Commercial Pricing, SAP MM Supplier Info,
 * GS1 Multi-Barcode, ECM Revisions, Kit/Relations, Omnichannel PIM, PLM Audit & Settings.
 */
export default class extends BaseSchema {
  async up() {
    if (!(await this.schema.hasTable('product_pricelists'))) {
      this.schema.createTable('product_pricelists', (table) => {
        table.increments('id').primary()
        table.string('name', 160).notNullable()
        table.string('code', 60).nullable()
        table.integer('company_id').unsigned().nullable()
        table.string('currency', 10).notNullable().defaultTo('TRY')
        table.string('discount_policy', 30).notNullable().defaultTo('with_discount')
        table.boolean('is_active').notNullable().defaultTo(true)
        table.text('notes').nullable()
        table.timestamp('deleted_at', { useTz: true }).nullable()
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
      })
    }

    if (!(await this.schema.hasTable('pricelist_items'))) {
      this.schema.createTable('pricelist_items', (table) => {
        table.increments('id').primary()
        table
          .integer('pricelist_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_pricelists')
          .onDelete('CASCADE')
        table
          .integer('product_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('CASCADE')
        table
          .integer('category_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('product_categories')
          .onDelete('CASCADE')
        table.decimal('min_quantity', 12, 2).notNullable().defaultTo(1)
        table.string('compute_price', 20).notNullable().defaultTo('percentage') // percentage | fixed
        table.decimal('fixed_price', 14, 2).notNullable().defaultTo(0)
        table.decimal('percent_discount', 6, 2).notNullable().defaultTo(0)
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
      })
    }

    if (!(await this.schema.hasTable('product_supplier_infos'))) {
      this.schema.createTable('product_supplier_infos', (table) => {
        table.increments('id').primary()
        table
          .integer('product_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('CASCADE')
        table.integer('supplier_id').unsigned().nullable()
        table.string('supplier_name', 180).notNullable()
        table.string('supplier_product_code', 100).nullable()
        table.decimal('min_qty', 12, 2).notNullable().defaultTo(1)
        table.decimal('price', 14, 2).notNullable().defaultTo(0)
        table.string('currency_code', 10).notNullable().defaultTo('TRY')
        table.integer('lead_time_days').notNullable().defaultTo(3)
        table.boolean('is_preferred').notNullable().defaultTo(false)
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
      })
    }

    if (!(await this.schema.hasTable('product_barcodes'))) {
      this.schema.createTable('product_barcodes', (table) => {
        table.increments('id').primary()
        table
          .integer('product_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('CASCADE')
        table.string('barcode', 100).notNullable().unique()
        table.string('barcode_type', 20).notNullable().defaultTo('EAN13')
        table.string('uom_label', 60).notNullable().defaultTo('Adet')
        table.decimal('packaging_qty', 12, 2).notNullable().defaultTo(1)
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
      })
    }

    if (!(await this.schema.hasTable('product_revisions'))) {
      this.schema.createTable('product_revisions', (table) => {
        table.increments('id').primary()
        table
          .integer('product_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('CASCADE')
        table.string('revision_code', 40).notNullable()
        table.string('summary', 255).notNullable()
        table.text('change_reason').nullable()
        table.string('status', 20).notNullable().defaultTo('draft') // draft | approved | superseded
        table.string('effective_from', 30).nullable()
        table.text('snapshot_json').nullable()
        table.string('created_by_name', 120).nullable()
        table.string('approved_by_name', 120).nullable()
        table.timestamp('approved_at', { useTz: true }).nullable()
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
      })
    }

    if (!(await this.schema.hasTable('product_relations'))) {
      this.schema.createTable('product_relations', (table) => {
        table.increments('id').primary()
        table
          .integer('product_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('CASCADE')
        table
          .integer('related_product_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('CASCADE')
        table.string('relation_type', 30).notNullable().defaultTo('alternative')
        table.decimal('quantity', 12, 2).notNullable().defaultTo(1)
        table.boolean('is_optional').notNullable().defaultTo(false)
        table.string('notes', 255).nullable()
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
      })
    }

    if (!(await this.schema.hasTable('product_channels'))) {
      this.schema.createTable('product_channels', (table) => {
        table.increments('id').primary()
        table
          .integer('product_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('CASCADE')
        table.string('channel_code', 40).notNullable()
        table.boolean('is_published').notNullable().defaultTo(false)
        table.string('channel_title', 255).nullable()
        table.decimal('channel_price', 14, 2).nullable()
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
        table.unique(['product_id', 'channel_code'])
      })
    }

    if (!(await this.schema.hasTable('product_lifecycle_logs'))) {
      this.schema.createTable('product_lifecycle_logs', (table) => {
        table.increments('id').primary()
        table
          .integer('product_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('CASCADE')
        table.string('from_stage', 30).notNullable()
        table.string('to_stage', 30).notNullable()
        table.string('reason', 255).nullable()
        table.string('changed_by_name', 120).nullable()
        table.timestamp('created_at', { useTz: true }).notNullable()
      })
    }

    if (!(await this.schema.hasTable('product_settings'))) {
      this.schema.createTable('product_settings', (table) => {
        table.increments('id').primary()
        table.string('key', 120).notNullable().unique()
        table.text('value').nullable()
        table.string('updated_by', 120).nullable()
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('product_settings')
    this.schema.dropTableIfExists('product_lifecycle_logs')
    this.schema.dropTableIfExists('product_channels')
    this.schema.dropTableIfExists('product_relations')
    this.schema.dropTableIfExists('product_revisions')
    this.schema.dropTableIfExists('product_barcodes')
    this.schema.dropTableIfExists('product_supplier_infos')
    this.schema.dropTableIfExists('pricelist_items')
    this.schema.dropTableIfExists('product_pricelists')
  }
}
