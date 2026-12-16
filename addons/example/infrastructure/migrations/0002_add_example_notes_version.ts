import { defineMigration } from '@atlas/sdk'

/** Optimistic concurrency için version kolonu (PDF 7.7). Schema builder örneği. */
export default defineMigration((schema) => {
  schema.alterTable('example_notes', (table) => {
    table.integer('version').notNullable().defaultTo(1)
  })
})
