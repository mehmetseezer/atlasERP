import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    if (!(await this.schema.hasTable('stock_scraps'))) {
      this.schema.createTable('stock_scraps', (table) => {
        table.increments('id').notNullable()
        table.string('ref', 64).notNullable()
        table.integer('company_id').unsigned().nullable()
        table.integer('product_id').unsigned().notNullable()
        table.integer('location_id').unsigned().nullable()
        table.integer('scrap_location_id').unsigned().nullable()
        table.integer('lot_id').unsigned().nullable()
        table.decimal('qty', 14, 3).notNullable().defaultTo(1)
        table.decimal('unit_cost', 14, 2).notNullable().defaultTo(0)
        table.decimal('total_loss', 14, 2).notNullable().defaultTo(0)
        table.string('reason_code', 40).notNullable().defaultTo('damaged')
        table.string('status', 24).notNullable().defaultTo('draft')
        table.text('notes').nullable()
        table.string('validated_by', 120).nullable()
        table.timestamp('validated_at').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.index(['company_id', 'status'])
        table.index(['product_id'])
      })
    }

    if (!(await this.schema.hasTable('stock_valuation_layers'))) {
      this.schema.createTable('stock_valuation_layers', (table) => {
        table.increments('id').notNullable()
        table.integer('company_id').unsigned().nullable()
        table.integer('product_id').unsigned().notNullable()
        table.integer('stock_move_id').unsigned().nullable()
        table.decimal('qty', 14, 3).notNullable().defaultTo(0)
        table.decimal('remaining_qty', 14, 3).notNullable().defaultTo(0)
        table.decimal('unit_cost', 14, 2).notNullable().defaultTo(0)
        table.decimal('value', 14, 2).notNullable().defaultTo(0)
        table.string('method', 24).notNullable().defaultTo('avco')
        table.string('description', 255).nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.index(['company_id', 'product_id'])
      })
    }

    if (!(await this.schema.hasTable('stock_settings'))) {
      this.schema.createTable('stock_settings', (table) => {
        table.increments('id').notNullable()
        table.integer('company_id').unsigned().notNullable().unique()
        table.string('valuation_method', 24).notNullable().defaultTo('avco')
        table.boolean('allow_negative_stock').notNullable().defaultTo(false)
        table.boolean('auto_confirm_movements').notNullable().defaultTo(false)
        table.boolean('auto_reserve_on_sale').notNullable().defaultTo(true)
        table.boolean('track_lots').notNullable().defaultTo(true)
        table.boolean('track_expiration').notNullable().defaultTo(true)
        table.integer('alert_days_before_expiry').notNullable().defaultTo(30)
        table.decimal('cycle_count_tolerance_pct', 6, 2).notNullable().defaultTo(2.0)
        table.integer('inbound_steps').notNullable().defaultTo(1)
        table.integer('outbound_steps').notNullable().defaultTo(1)
        table.string('default_location', 120).notNullable().defaultTo('Ana Depo / Stok')
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('stock_settings')
    this.schema.dropTableIfExists('stock_valuation_layers')
    this.schema.dropTableIfExists('stock_scraps')
  }
}
