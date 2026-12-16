/**
 * Şema builder migration'ları (PDF 5.5, 7.3, ADR-0001). Modül migration'ları
 * `.sql` dosyası ya da `defineMigration()` döndüren bir `.ts` dosyası olabilir.
 * Builder'a yalnızca tablo işlemleri açılır: ham SQL yok, her tablo modülün
 * önekini taşımalı ve üretilen SQL taşınabilirlik kurallarından geçmeli.
 */
import type { Knex } from 'knex'

export type TableBuilder = Knex.CreateTableBuilder
export type AlterTableBuilder = Knex.AlterTableBuilder

export interface MigrationSchema {
  createTable(table: string, build: (t: TableBuilder) => void): MigrationSchema
  alterTable(table: string, build: (t: AlterTableBuilder) => void): MigrationSchema
  dropTable(table: string): MigrationSchema
  dropTableIfExists(table: string): MigrationSchema
  renameTable(from: string, to: string): MigrationSchema
  hasTable(table: string): Promise<boolean>
  hasColumn(table: string, column: string): Promise<boolean>
}

export interface MigrationDefinition {
  readonly kind: 'atlas.migration'
  /** Yalnızca ileri yönlü: geri alma yedekten dönüşle yapılır (PDF 7.3). */
  up(schema: MigrationSchema): void | Promise<void>
}

export function defineMigration(up: MigrationDefinition['up']): MigrationDefinition {
  return Object.freeze({ kind: 'atlas.migration' as const, up })
}

export function isMigrationDefinition(value: unknown): value is MigrationDefinition {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { kind?: unknown }).kind === 'atlas.migration' &&
    typeof (value as { up?: unknown }).up === 'function'
  )
}
