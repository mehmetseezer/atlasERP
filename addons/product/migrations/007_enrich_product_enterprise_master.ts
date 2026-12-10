import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Odoo 18 + SAP MM Enterprise Material/Product Master Expansion:
 * - Enriches product_templates with Multi-UoM, Brand/MPN, GTIN, HS/GTİP Code, Origin,
 *   Costing Method (FIFO/AVCO/Standard), Logistics (Weight/Volume/Lead Time),
 *   Min/Max/Reorder Stock rules, Tax Rate, Warranty, and Lifecycle Stage.
 * - Creates product_supplier_infos (Vendor Pricelists & Lead Times)
 * - Creates product_barcodes (Multi-Barcode / Packaging Barcodes: Unit, Box, Pallet)
 */
export default class extends BaseSchema {
  async up() {
    this.schema.table('product_templates', (table) => {
      table.integer('uom_id').unsigned().nullable()
      table.integer('purchase_uom_id').unsigned().nullable()
      table.string('brand', 100).nullable()
      table.string('manufacturer_part_no', 100).nullable()
      table.string('gtin', 40).nullable()
      table.string('hs_code', 30).nullable()
      table.string('country_of_origin', 60).nullable().defaultTo('Türkiye')
      table.decimal('tax_rate', 5, 2).notNullable().defaultTo(20)
      table.string('costing_method', 24).notNullable().defaultTo('avco') // standard | fifo | avco
      table.decimal('weight_kg', 10, 3).nullable()
      table.decimal('volume_m3', 10, 4).nullable()
      table.integer('lead_time_days').notNullable().defaultTo(0)
      table.decimal('min_stock_qty', 12, 2).notNullable().defaultTo(0)
      table.decimal('max_stock_qty', 12, 2).notNullable().defaultTo(0)
      table.decimal('reorder_qty', 12, 2).notNullable().defaultTo(0)
      table.string('lifecycle_stage', 24).notNullable().defaultTo('active') // draft | active | eol | archived
      table.integer('warranty_months').notNullable().defaultTo(24)
    })

    this.schema.createTable('product_supplier_infos', (table) => {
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
        .integer('supplier_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('contacts')
        .onDelete('SET NULL')
      table.string('supplier_name', 160).notNullable()
      table.string('supplier_product_code', 100).nullable()
      table.decimal('min_qty', 12, 2).notNullable().defaultTo(1)
      table.decimal('price', 14, 2).notNullable().defaultTo(0)
      table.string('currency_code', 10).notNullable().defaultTo('TRY')
      table.integer('lead_time_days').notNullable().defaultTo(3)
      table.boolean('is_preferred').notNullable().defaultTo(false)
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    this.schema.createTable('product_barcodes', (table) => {
      table.increments('id').primary()
      table
        .integer('product_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('CASCADE')
        .index()
      table.string('barcode', 80).notNullable().unique()
      table.string('barcode_type', 24).notNullable().defaultTo('EAN13') // EAN13 | CODE128 | GTIN14 | QR
      table.string('uom_label', 60).notNullable().defaultTo('Adet')
      table.decimal('packaging_qty', 12, 2).notNullable().defaultTo(1)
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    this.defer(async (db) => {
      const defaultUom = await db.from('uom_uoms').orderBy('id', 'asc').first()
      if (defaultUom) {
        await db
          .from('product_templates')
          .whereNull('uom_id')
          .update({ uom_id: defaultUom.id, purchase_uom_id: defaultUom.id })
      }
    })
  }

  async down() {
    this.schema.dropTable('product_barcodes')
    this.schema.dropTable('product_supplier_infos')
    this.schema.table('product_templates', (table) => {
      table.dropColumn('uom_id')
      table.dropColumn('purchase_uom_id')
      table.dropColumn('brand')
      table.dropColumn('manufacturer_part_no')
      table.dropColumn('gtin')
      table.dropColumn('hs_code')
      table.dropColumn('country_of_origin')
      table.dropColumn('tax_rate')
      table.dropColumn('costing_method')
      table.dropColumn('weight_kg')
      table.dropColumn('volume_m3')
      table.dropColumn('lead_time_days')
      table.dropColumn('min_stock_qty')
      table.dropColumn('max_stock_qty')
      table.dropColumn('reorder_qty')
      table.dropColumn('lifecycle_stage')
      table.dropColumn('warranty_months')
    })
  }
}
