import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. stock_warehouses
    if (!(await this.schema.hasTable('stock_warehouses'))) {
      this.schema.createTable('stock_warehouses', (table) => {
        table.increments('id').notNullable()
        table.string('name', 128).notNullable()
        table.string('code', 16).notNullable()
        table
          .integer('company_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('companies')
          .onDelete('CASCADE')
        table
          .integer('view_location_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('stock_locations')
          .onDelete('SET NULL')
        table
          .integer('lot_stock_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('stock_locations')
          .onDelete('SET NULL')
        table.boolean('is_active').notNullable().defaultTo(true)

        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.unique(['company_id', 'code'])
      })
    }

    // 2. Enhance stock_locations
    if (await this.schema.hasTable('stock_locations')) {
      this.schema.table('stock_locations', (table) => {
        table.integer('company_id').unsigned().nullable()
        table.string('complete_name', 255).nullable()
        table.string('usage', 32).nullable().defaultTo('internal') // internal | customer | supplier | inventory_loss | transit
      })
    }

    // 3. stock_pickings
    if (!(await this.schema.hasTable('stock_pickings'))) {
      this.schema.createTable('stock_pickings', (table) => {
        table.increments('id').notNullable()
        table.string('name', 64).notNullable()
        table
          .integer('company_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('companies')
          .onDelete('CASCADE')
        table.string('origin', 64).nullable()
        table.string('picking_type', 32).notNullable().defaultTo('outgoing') // outgoing | incoming | internal
        table
          .integer('partner_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('partners')
          .onDelete('RESTRICT')
        table
          .integer('location_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('stock_locations')
          .onDelete('RESTRICT')
        table
          .integer('location_dest_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('stock_locations')
          .onDelete('RESTRICT')
        table.string('state', 32).notNullable().defaultTo('draft') // draft | confirmed | assigned | done | cancelled
        table.timestamp('date_done').nullable()
        table.integer('version').notNullable().defaultTo(1)

        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.unique(['company_id', 'name'])
      })
    }

    // 4. stock_moves enhancement
    if (await this.schema.hasTable('stock_moves')) {
      this.schema.table('stock_moves', (table) => {
        table.integer('company_id').unsigned().nullable()
        table.integer('picking_id').unsigned().nullable()
        table.decimal('product_uom_qty', 12, 4).nullable().defaultTo(1.0)
        table.decimal('quantity_done', 12, 4).nullable().defaultTo(0.0)
        table.integer('product_uom').unsigned().nullable()
        table.string('state', 32).nullable().defaultTo('draft') // draft | confirmed | assigned | done | cancelled
        table.integer('version').nullable().defaultTo(1)
      })
    }

    // 5. stock_move_lines
    if (!(await this.schema.hasTable('stock_move_lines'))) {
      this.schema.createTable('stock_move_lines', (table) => {
        table.increments('id').notNullable()
        table
          .integer('move_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('stock_moves')
          .onDelete('CASCADE')
        table
          .integer('picking_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('stock_pickings')
          .onDelete('CASCADE')
        table
          .integer('product_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('RESTRICT')
        table
          .integer('location_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('stock_locations')
          .onDelete('RESTRICT')
        table
          .integer('location_dest_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('stock_locations')
          .onDelete('RESTRICT')
        table.decimal('quantity', 12, 4).notNullable().defaultTo(0.0)
        table
          .integer('uom_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('uom_uoms')
          .onDelete('RESTRICT')
        table
          .integer('lot_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('stock_lots')
          .onDelete('SET NULL')
        table.string('state', 32).notNullable().defaultTo('draft')
        table.timestamp('executed_at').nullable()

        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.index(['move_id', 'product_id'])
      })
    }

    // 6. Enhance stock_quants
    if (await this.schema.hasTable('stock_quants')) {
      this.schema.table('stock_quants', (table) => {
        table
          .integer('company_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('companies')
          .onDelete('CASCADE')
        table.integer('version').nullable().defaultTo(1)
      })
    }

    // 7. stock_reservations
    if (!(await this.schema.hasTable('stock_reservations'))) {
      this.schema.createTable('stock_reservations', (table) => {
        table.increments('id').notNullable()
        table
          .integer('stock_move_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('stock_moves')
          .onDelete('CASCADE')
        table
          .integer('stock_quant_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('stock_quants')
          .onDelete('RESTRICT')
        table.decimal('quantity', 12, 4).notNullable()
        table.string('status', 32).notNullable().defaultTo('active') // active | released | consumed | cancelled
        table.timestamp('released_at').nullable()
        table.timestamp('consumed_at').nullable()

        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.index(['stock_quant_id', 'status'])
        table.index(['stock_move_id', 'status'])
      })
    }

    // 8. stock_ledger_entries (Append-Only Ground Truth)
    if (!(await this.schema.hasTable('stock_ledger_entries'))) {
      this.schema.createTable('stock_ledger_entries', (table) => {
        table.increments('id').notNullable()
        table
          .integer('company_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('companies')
          .onDelete('CASCADE')
        table
          .integer('product_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('product_templates')
          .onDelete('RESTRICT')
        table
          .integer('location_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('stock_locations')
          .onDelete('RESTRICT')
        table
          .integer('lot_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('stock_lots')
          .onDelete('SET NULL')
        table.decimal('quantity_delta', 12, 4).notNullable() // signed: negative for outgoing, positive for incoming
        table
          .integer('move_line_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('stock_move_lines')
          .onDelete('SET NULL')
        table.string('reference', 128).nullable()

        table.timestamp('created_at').notNullable()

        table.index(['company_id', 'product_id', 'location_id', 'lot_id'])
        table.index(['reference'])
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('stock_ledger_entries')
    this.schema.dropTableIfExists('stock_reservations')
    this.schema.dropTableIfExists('stock_move_lines')
    this.schema.dropTableIfExists('stock_pickings')
    this.schema.dropTableIfExists('stock_warehouses')
  }
}
