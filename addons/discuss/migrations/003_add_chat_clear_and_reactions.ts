import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    if (!(await this.schema.hasColumn('discuss_members', 'cleared_before_message_id'))) {
      this.schema.alterTable('discuss_members', (table) => {
        table.integer('cleared_before_message_id').notNullable().defaultTo(0)
      })
    }
    if (!(await this.schema.hasColumn('discuss_members', 'is_hidden'))) {
      this.schema.alterTable('discuss_members', (table) => {
        table.boolean('is_hidden').notNullable().defaultTo(false)
      })
    }
    if (!(await this.schema.hasColumn('discuss_messages', 'reactions_json'))) {
      this.schema.alterTable('discuss_messages', (table) => {
        table.text('reactions_json').nullable()
      })
    }
    if (!(await this.schema.hasColumn('discuss_messages', 'is_deleted'))) {
      this.schema.alterTable('discuss_messages', (table) => {
        table.boolean('is_deleted').notNullable().defaultTo(false)
      })
    }
  }

  async down() {
    if (await this.schema.hasColumn('discuss_messages', 'is_deleted')) {
      this.schema.alterTable('discuss_messages', (table) => table.dropColumn('is_deleted'))
    }
    if (await this.schema.hasColumn('discuss_messages', 'reactions_json')) {
      this.schema.alterTable('discuss_messages', (table) => table.dropColumn('reactions_json'))
    }
    if (await this.schema.hasColumn('discuss_members', 'is_hidden')) {
      this.schema.alterTable('discuss_members', (table) => table.dropColumn('is_hidden'))
    }
    if (await this.schema.hasColumn('discuss_members', 'cleared_before_message_id')) {
      this.schema.alterTable('discuss_members', (table) =>
        table.dropColumn('cleared_before_message_id')
      )
    }
  }
}
