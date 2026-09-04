import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Proje görevlerine Gantt Şeması alanları eklenir.
 * SQLite ADD COLUMN destekler — alterTable yerine schema.table() kullanılır.
 * FK referansı (self-referential) soft-ref olarak tutulur.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.table('project_tasks', (table) => {
      table.string('start_date', 20).nullable()
      table.integer('progress').defaultTo(0)
      table.integer('depends_on_task_id').unsigned().nullable() // soft-ref: project_tasks
    })
  }

  async down() {
    this.schema.table('project_tasks', (table) => {
      table.dropColumn('depends_on_task_id')
      table.dropColumn('progress')
      table.dropColumn('start_date')
    })
  }
}
