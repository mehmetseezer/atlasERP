import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('discuss_channels', (table) => {
      table.increments('id').primary()
      table.string('name', 120).notNullable()
      table.string('slug', 120).notNullable().unique()
      table.string('type', 20).notNullable().defaultTo('channel') // channel | direct
      table.string('description', 255).nullable()
      table.boolean('is_private').notNullable().defaultTo(false)
      table.integer('created_by').unsigned().nullable()
      table.timestamp('last_message_at').nullable()
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    this.schema.createTable('discuss_members', (table) => {
      table.increments('id').primary()
      table
        .integer('channel_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('discuss_channels')
        .onDelete('CASCADE')
        .index()
      table.integer('user_id').unsigned().notNullable().index()
      table.integer('last_read_message_id').unsigned().notNullable().defaultTo(0)
      table.boolean('is_muted').notNullable().defaultTo(false)
      table.timestamp('created_at').notNullable()
      table.unique(['channel_id', 'user_id'])
    })

    this.schema.createTable('discuss_messages', (table) => {
      table.increments('id').primary()
      table
        .integer('channel_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('discuss_channels')
        .onDelete('CASCADE')
        .index()
      table.integer('sender_id').unsigned().notNullable().index()
      table.string('sender_name', 120).notNullable()
      table.text('body').notNullable()
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable('discuss_messages')
    this.schema.dropTable('discuss_members')
    this.schema.dropTable('discuss_channels')
  }
}
