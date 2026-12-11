import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Purchase Settings (Self-contained persistent config)
    if (!(await this.schema.hasTable('purchase_settings'))) {
      this.schema.createTable('purchase_settings', (table) => {
        table.increments('id').notNullable()
        table.string('key', 120).notNullable().unique()
        table.text('value').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 2. Purchase Requisitions (PR — Internal Demand)
    if (!(await this.schema.hasTable('purchase_requisitions'))) {
      this.schema.createTable('purchase_requisitions', (table) => {
        table.increments('id').notNullable()
        table.string('ref', 40).notNullable().unique()
        table.string('title', 200).notNullable()
        table.string('department', 120).nullable()
        table.string('requester_name', 120).nullable()
        table.date('needed_by_date').nullable()
        table.string('priority', 20).notNullable().defaultTo('normal')
        table.string('status', 24).notNullable().defaultTo('draft').index()
        table.decimal('estimated_total', 14, 2).notNullable().defaultTo(0)
        table.integer('converted_po_id').unsigned().nullable()
        table.text('notes').nullable()
        table.integer('company_id').unsigned().nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    if (!(await this.schema.hasTable('purchase_requisition_lines'))) {
      this.schema.createTable('purchase_requisition_lines', (table) => {
        table.increments('id').notNullable()
        table
          .integer('requisition_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('purchase_requisitions')
          .onDelete('CASCADE')
        table.integer('product_id').unsigned().nullable()
        table.string('product_name', 200).notNullable()
        table.decimal('qty', 12, 2).notNullable().defaultTo(1)
        table.decimal('estimated_unit_price', 14, 2).notNullable().defaultTo(0)
        table.decimal('subtotal', 14, 2).notNullable().defaultTo(0)
        table.text('notes').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 3. Multi-Vendor RFQ & Bid Comparison Matrix
    if (!(await this.schema.hasTable('purchase_rfqs'))) {
      this.schema.createTable('purchase_rfqs', (table) => {
        table.increments('id').notNullable()
        table.string('ref', 40).notNullable().unique()
        table.string('title', 200).notNullable()
        table.integer('requisition_id').unsigned().nullable()
        table.date('deadline_date').nullable()
        table.string('status', 24).notNullable().defaultTo('open').index()
        table.integer('awarded_vendor_id').unsigned().nullable()
        table.integer('awarded_po_id').unsigned().nullable()
        table.text('notes').nullable()
        table.integer('company_id').unsigned().nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    if (!(await this.schema.hasTable('purchase_rfq_bids'))) {
      this.schema.createTable('purchase_rfq_bids', (table) => {
        table.increments('id').notNullable()
        table
          .integer('rfq_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('purchase_rfqs')
          .onDelete('CASCADE')
        table.integer('supplier_id').unsigned().notNullable()
        table.decimal('total_price', 14, 2).notNullable().defaultTo(0)
        table.string('currency_code', 8).notNullable().defaultTo('TRY')
        table.integer('lead_time_days').notNullable().defaultTo(7)
        table.string('payment_terms', 80).nullable()
        table.integer('quality_score').notNullable().defaultTo(80)
        table.boolean('is_winner').notNullable().defaultTo(false)
        table.text('notes').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 4. Blanket Purchase Agreements / Framework Contracts
    if (!(await this.schema.hasTable('purchase_agreements'))) {
      this.schema.createTable('purchase_agreements', (table) => {
        table.increments('id').notNullable()
        table.string('ref', 40).notNullable().unique()
        table.string('title', 200).notNullable()
        table.integer('supplier_id').unsigned().notNullable()
        table.string('agreement_type', 24).notNullable().defaultTo('blanket')
        table.date('start_date').notNullable()
        table.date('end_date').notNullable()
        table.decimal('target_amount', 14, 2).notNullable().defaultTo(0)
        table.decimal('consumed_amount', 14, 2).notNullable().defaultTo(0)
        table.string('currency_code', 8).notNullable().defaultTo('TRY')
        table.string('payment_terms', 80).nullable()
        table.string('status', 24).notNullable().defaultTo('active').index()
        table.text('notes').nullable()
        table.integer('company_id').unsigned().nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 5. Enrich existing purchase_orders table (100% backward-compatible)
    const hasExpectedDate = await this.schema.hasColumn('purchase_orders', 'expected_date')
    if (!hasExpectedDate) {
      this.schema.alterTable('purchase_orders', (table) => {
        table.date('expected_date').nullable()
        table.string('payment_term', 40).nullable()
        table.string('incoterms', 24).nullable()
        table.integer('requisition_id').unsigned().nullable()
        table.integer('agreement_id').unsigned().nullable()
        table.string('three_way_match_status', 24).notNullable().defaultTo('pending')
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('purchase_agreements')
    this.schema.dropTableIfExists('purchase_rfq_bids')
    this.schema.dropTableIfExists('purchase_rfqs')
    this.schema.dropTableIfExists('purchase_requisition_lines')
    this.schema.dropTableIfExists('purchase_requisitions')
    this.schema.dropTableIfExists('purchase_settings')
  }
}
