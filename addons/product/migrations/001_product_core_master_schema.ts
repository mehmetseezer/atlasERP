import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Greenfield Migration 001 — Core Product Master, Templates, Company Releases,
 * Hierarchical Categories, UoM Engine, Typed Attributes & Variants.
 * Preserves public table names (`product_templates`, `product_categories`, `uom_uoms`)
 * for zero-regression compatibility across the other 16 ERP modules.
 */
export default class extends BaseSchema {
  async up() {
    if (!(await this.schema.hasTable('product_categories'))) {
      this.schema.createTable('product_categories', (table) => {
        table.increments('id').primary()
        table.string('name', 150).notNullable()
        table.string('code', 60).nullable()
        table.text('description').nullable()
        table
          .integer('parent_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('product_categories')
          .onDelete('SET NULL')
        table.integer('sequence').defaultTo(10)
        table.boolean('is_active').notNullable().defaultTo(true)
        table.integer('company_id').unsigned().nullable()
        table.timestamp('deleted_at', { useTz: true }).nullable()
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
      })
    }

    if (!(await this.schema.hasTable('uom_categories'))) {
      this.schema.createTable('uom_categories', (table) => {
        table.increments('id').primary()
        table.string('name', 120).notNullable()
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
      })
    }

    if (!(await this.schema.hasTable('uom_uoms'))) {
      this.schema.createTable('uom_uoms', (table) => {
        table.increments('id').primary()
        table
          .integer('category_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('uom_categories')
          .onDelete('CASCADE')
        table.string('name', 120).notNullable()
        table.string('uom_type', 20).notNullable().defaultTo('reference') // reference | bigger | smaller
        table.decimal('factor', 14, 6).notNullable().defaultTo(1)
        table.decimal('rounding', 10, 4).notNullable().defaultTo(0.01)
        table.boolean('active').notNullable().defaultTo(true)
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
      })
    }

    if (!(await this.schema.hasTable('product_item_templates'))) {
      this.schema.createTable('product_item_templates', (table) => {
        table.increments('id').primary()
        table.string('name', 160).notNullable()
        table.string('code', 60).nullable()
        table.text('description').nullable()
        table.string('default_type', 40).notNullable().defaultTo('storable')
        table
          .integer('default_category_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('product_categories')
          .onDelete('SET NULL')
        table
          .integer('default_uom_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('uom_uoms')
          .onDelete('SET NULL')
        table.decimal('default_tax_rate', 5, 2).notNullable().defaultTo(20)
        table.string('default_costing_method', 20).notNullable().defaultTo('avco')
        table.string('default_tracking_type', 20).notNullable().defaultTo('none')
        table.string('default_lifecycle_stage', 30).notNullable().defaultTo('active')
        table.integer('default_warranty_months').notNullable().defaultTo(24)
        table.boolean('default_can_be_sold').notNullable().defaultTo(true)
        table.boolean('default_can_be_purchased').notNullable().defaultTo(true)
        table.boolean('is_active').notNullable().defaultTo(true)
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
      })
    }

    if (!(await this.schema.hasTable('product_templates'))) {
      this.schema.createTable('product_templates', (table) => {
        table.increments('id').primary()
        table.string('name', 255).notNullable()
        table.string('internal_ref', 100).nullable().index()
        table.text('description').nullable()
        table.decimal('price', 14, 2).notNullable().defaultTo(0)
        table.decimal('cost', 14, 2).notNullable().defaultTo(0)
        table
          .integer('category_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('product_categories')
          .onDelete('SET NULL')
        table
          .integer('item_template_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('product_item_templates')
          .onDelete('SET NULL')
        table.string('status', 30).notNullable().defaultTo('active')
        table.string('barcode', 100).nullable().index()
        table.boolean('can_be_sold').notNullable().defaultTo(true)
        table.boolean('can_be_purchased').notNullable().defaultTo(true)
        table.string('type', 40).notNullable().defaultTo('storable').index()
        table.string('tracking_type', 20).notNullable().defaultTo('none')
        table.boolean('use_expiration_date').notNullable().defaultTo(false)
        table.integer('shelf_life_days').notNullable().defaultTo(0)
        table.integer('alert_days').notNullable().defaultTo(0)
        table.integer('removal_days').notNullable().defaultTo(0)
        table
          .integer('uom_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('uom_uoms')
          .onDelete('SET NULL')
        table
          .integer('purchase_uom_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('uom_uoms')
          .onDelete('SET NULL')
        table.string('brand', 120).nullable().index()
        table.string('manufacturer_part_no', 120).nullable()
        table.string('gtin', 64).nullable()
        table.string('hs_code', 40).nullable()
        table.string('country_of_origin', 80).nullable().defaultTo('Türkiye')
        table.decimal('tax_rate', 5, 2).notNullable().defaultTo(20)
        table.string('costing_method', 20).notNullable().defaultTo('avco')
        table.decimal('weight_kg', 12, 4).nullable()
        table.decimal('volume_m3', 12, 5).nullable()
        table.integer('lead_time_days').notNullable().defaultTo(0)
        table.decimal('min_stock_qty', 12, 2).notNullable().defaultTo(0)
        table.decimal('max_stock_qty', 12, 2).notNullable().defaultTo(0)
        table.decimal('reorder_qty', 12, 2).notNullable().defaultTo(0)
        table.string('lifecycle_stage', 30).notNullable().defaultTo('active').index()
        table.integer('warranty_months').notNullable().defaultTo(24)
        table.integer('company_id').unsigned().nullable()
        table.timestamp('deleted_at', { useTz: true }).nullable()
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
      })
    }

    if (!(await this.schema.hasTable('product_company_releases'))) {
      this.schema.createTable('product_company_releases', (table) => {
        table.increments('id').primary()
        table
          .integer('product_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('CASCADE')
        table.integer('company_id').unsigned().notNullable()
        table.string('company_sku', 100).nullable()
        table.decimal('sales_price', 14, 2).nullable()
        table.decimal('cost_price', 14, 2).nullable()
        table.decimal('tax_rate', 5, 2).nullable()
        table.string('costing_method', 20).nullable()
        table.boolean('can_be_sold').notNullable().defaultTo(true)
        table.boolean('can_be_purchased').notNullable().defaultTo(true)
        table.boolean('is_active').notNullable().defaultTo(true)
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
        table.unique(['product_id', 'company_id'])
      })
    }

    if (!(await this.schema.hasTable('product_attributes'))) {
      this.schema.createTable('product_attributes', (table) => {
        table.increments('id').primary()
        table.string('name', 120).notNullable()
        table.string('code', 60).nullable()
        table.string('data_type', 30).notNullable().defaultTo('select') // select | text | number | boolean | color | measurement
        table.string('attribute_group', 80).notNullable().defaultTo('Teknik Özellikler')
        table.string('unit', 30).nullable()
        table.boolean('is_variant_dimension').notNullable().defaultTo(true)
        table.boolean('is_required').notNullable().defaultTo(false)
        table.integer('sequence').notNullable().defaultTo(10)
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
      })
    }

    if (!(await this.schema.hasTable('product_attribute_values'))) {
      this.schema.createTable('product_attribute_values', (table) => {
        table.increments('id').primary()
        table
          .integer('attribute_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_attributes')
          .onDelete('CASCADE')
        table.string('name', 120).notNullable()
        table.string('color_code', 30).nullable()
        table.integer('sequence').notNullable().defaultTo(10)
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
      })
    }

    if (!(await this.schema.hasTable('product_attribute_entries'))) {
      this.schema.createTable('product_attribute_entries', (table) => {
        table.increments('id').primary()
        table
          .integer('product_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('CASCADE')
        table
          .integer('attribute_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_attributes')
          .onDelete('CASCADE')
        table.string('value_text', 255).notNullable()
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
        table.unique(['product_id', 'attribute_id'])
      })
    }

    if (!(await this.schema.hasTable('product_variants'))) {
      this.schema.createTable('product_variants', (table) => {
        table.increments('id').primary()
        table
          .integer('product_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('CASCADE')
        table.string('combination_name', 255).notNullable()
        table.string('sku', 100).nullable().index()
        table.string('barcode', 100).nullable().index()
        table.decimal('price_extra', 14, 2).notNullable().defaultTo(0)
        table.decimal('cost_extra', 14, 2).notNullable().defaultTo(0)
        table.decimal('on_hand', 12, 2).notNullable().defaultTo(0)
        table.boolean('is_active').notNullable().defaultTo(true)
        table.timestamp('created_at', { useTz: true }).notNullable()
        table.timestamp('updated_at', { useTz: true }).nullable()
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('product_variants')
    this.schema.dropTableIfExists('product_attribute_entries')
    this.schema.dropTableIfExists('product_attribute_values')
    this.schema.dropTableIfExists('product_attributes')
    this.schema.dropTableIfExists('product_company_releases')
    this.schema.dropTableIfExists('product_templates')
    this.schema.dropTableIfExists('product_item_templates')
    this.schema.dropTableIfExists('uom_uoms')
    this.schema.dropTableIfExists('uom_categories')
    this.schema.dropTableIfExists('product_categories')
  }
}
