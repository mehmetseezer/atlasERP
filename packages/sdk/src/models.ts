/**
 * Lucid modelleri (PDF 4.3 infrastructure/persistence/models, ADR-0001).
 * Modüller Lucid'i doğrudan değil, bu yüzey üzerinden kullanır (PDF 2.4:
 * addons yalnızca @atlas/sdk ve @atlas/kernel import eder).
 *
 * Projede derleme adımı yoktur (Node'un yerleşik TypeScript desteği) ve
 * dekoratörler çalışmaz; kolonlar `defineModel` ile bildirilir. Model,
 * `ctx.data.model()` ile modül kapsamına bağlanmadan kullanılamaz: bağlama,
 * company_id filtresini, örtük transaction'ı ve optimistic concurrency'yi ekler.
 */
import { BaseModel } from '@adonisjs/lucid/orm'
import type { LucidModel } from '@adonisjs/lucid/types/model'

export { BaseModel }
export type { LucidModel, LucidRow, ModelObject } from '@adonisjs/lucid/types/model'
export type { ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'

export interface ColumnDefinition {
  readonly isPrimary?: boolean
  /** Varsayılan: özniteliğin snake_case karşılığı (companyId → company_id). */
  readonly columnName?: string
  /** Serileştirmede kullanılacak ad; null ise serileştirilmez. */
  readonly serializeAs?: string | null
}

export interface ModelDefinition {
  readonly table: string
  readonly columns: Readonly<Record<string, ColumnDefinition>>
  /**
   * Kimlikler ULID olarak uygulamada üretilir (PDF 7.3); varsayılan true.
   * Veritabanının ürettiği kimlik (AUTOINCREMENT) taşınabilirlik kuralıyla yasaktır.
   */
  readonly selfAssignPrimaryKey?: boolean
}

export function defineModel<M extends LucidModel>(Model: M, definition: ModelDefinition): M {
  Model.table = definition.table
  Model.selfAssignPrimaryKey = definition.selfAssignPrimaryKey ?? true
  Model.boot()
  for (const [name, column] of Object.entries(definition.columns)) {
    if (column.isPrimary) Model.primaryKey = name
    Model.$addColumn(name, {
      ...(column.isPrimary ? { isPrimary: true } : {}),
      ...(column.columnName ? { columnName: column.columnName } : {}),
      ...(column.serializeAs !== undefined ? { serializeAs: column.serializeAs } : {}),
    })
  }
  return Model
}
