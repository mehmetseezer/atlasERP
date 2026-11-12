import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. outbox_events
    if (!(await this.schema.hasTable('outbox_events'))) {
      this.schema.createTable('outbox_events', (table) => {
        table.increments('id').notNullable()
        table.string('event_id', 36).notNullable().unique()
        table.string('event_type', 64).notNullable()
        table.string('aggregate_type', 32).notNullable()
        table.integer('aggregate_id').unsigned().notNullable()
        table.integer('aggregate_version').notNullable().defaultTo(1)
        table.text('payload').notNullable()
        table.string('status', 16).notNullable().defaultTo('pending')
        table.integer('attempt_count').notNullable().defaultTo(0)
        table.integer('max_attempts').notNullable().defaultTo(5)
        table.timestamp('available_at').notNullable()
        table.timestamp('locked_until').nullable()
        table.timestamp('processing_started_at').nullable()
        table.timestamp('processed_at').nullable()
        table.text('last_error').nullable()

        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()

        table.index(['status', 'available_at'])
        table.index(['aggregate_type', 'aggregate_id'])
      })
    }

    // 2. event_consumptions
    if (!(await this.schema.hasTable('event_consumptions'))) {
      this.schema.createTable('event_consumptions', (table) => {
        table.increments('id').notNullable()
        table.string('consumer_name', 64).notNullable()
        table.string('event_id', 36).notNullable()
        table.timestamp('processed_at').notNullable()

        table.timestamp('created_at').notNullable()

        table.unique(['consumer_name', 'event_id'])
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('event_consumptions')
    this.schema.dropTableIfExists('outbox_events')
  }
}
