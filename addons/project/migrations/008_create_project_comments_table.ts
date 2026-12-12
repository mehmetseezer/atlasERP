import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    if (!(await this.schema.hasTable('project_comments'))) {
      this.schema.createTable('project_comments', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().defaultTo(1).index()
        table
          .integer('project_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('projects')
          .onDelete('CASCADE')
        table.integer('author_id').unsigned().nullable()
        table.string('author_name', 120).notNullable()
        table.string('category', 30).notNullable().defaultTo('update')
        table.text('body').notNullable()
        table.timestamp('created_at')
        table.timestamp('updated_at')
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('project_comments')
  }
}
