import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. İş Merkezleri / İstasyonlar (Workcenters)
    this.schema.createTable('mrp_workcenters', (table) => {
      table.increments('id').primary()
      table.string('code', 50).notNullable().unique()
      table.string('name', 150).notNullable()
      table.decimal('cost_per_hour', 12, 2).defaultTo(250.0) // Saatlik makine/işçilik maliyeti (₺)
      table.decimal('capacity', 5, 2).defaultTo(1.0) // Eşzamanlı kapasite
      table.decimal('time_efficiency', 5, 2).defaultTo(100.0) // Verimlilik %
      table.boolean('is_active').defaultTo(true)
      table.text('notes').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 2. Reçete Operasyon Rotaları (BoM Routing Operations)
    this.schema.createTable('bom_operations', (table) => {
      table.increments('id').primary()
      table
        .integer('bom_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('boms')
        .onDelete('CASCADE')
      table
        .integer('workcenter_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('mrp_workcenters')
        .onDelete('RESTRICT')
      table.string('name', 150).notNullable()
      table.integer('sequence').defaultTo(10)
      table.decimal('duration_minutes', 8, 2).defaultTo(30.0) // Süre (dakika)
      table.text('description').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    // 3. Üretim Emri Operasyon İlerleme Satırları
    this.schema.createTable('manufacturing_order_operations', (table) => {
      table.increments('id').primary()
      table
        .integer('mo_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('manufacturing_orders')
        .onDelete('CASCADE')
      table
        .integer('workcenter_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('mrp_workcenters')
        .onDelete('RESTRICT')
      table.string('name', 150).notNullable()
      table.integer('sequence').defaultTo(10)
      table.decimal('planned_duration', 8, 2).defaultTo(30.0)
      table.decimal('actual_duration', 8, 2).defaultTo(0)
      table.string('status', 30).defaultTo('pending') // 'pending', 'in_progress', 'done'

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTableIfExists('manufacturing_order_operations')
    this.schema.dropTableIfExists('bom_operations')
    this.schema.dropTableIfExists('mrp_workcenters')
  }
}
