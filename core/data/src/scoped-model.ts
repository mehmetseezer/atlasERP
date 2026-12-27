import { Adapter } from '@adonisjs/lucid/orm'
import type { LucidModel, LucidRow, ModelAdapterOptions, ModelObject } from '@adonisjs/lucid/types/model'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { ConcurrencyError, InfrastructureError, NotFoundError, __ } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { SqliteDatabaseManager } from './database-manager.ts'
import type { DataScope } from './table-gateway.ts'
import type { TransactionManager } from './unit-of-work.ts'

interface ModelBinding {
  readonly scope: DataScope
  /** company_id / user_id kolonunun model özniteliği adı (örn. companyId). */
  readonly scopeAttribute: string | undefined
  readonly scopeColumn: string | undefined
  /** Optimistic concurrency için version özniteliği (varsa). */
  readonly versioned: boolean
}

type BoundModel = LucidModel & { $atlasBinding?: ModelBinding }

/**
 * Lucid model adapter'ı (PDF 7.6, 7.7; ADR-0001):
 *
 * - Aktif transaction örtük taşınır: Execution Context'te Unit of Work varsa
 *   model sorguları onun Lucid transaction'ında çalışır; yoksa okuma havuzunda.
 * - Yazma (insert/update/delete) yalnızca yazma UoW'u içinde yapılabilir.
 * - Company kapsamlı modellerde her sorguya company_id filtresi eklenir,
 *   insert'te company_id bağlamdan atanır, company_id değiştirilemez.
 * - `version` kolonu olan modellerde güncelleme optimistic concurrency ile
 *   yapılır; çakışmada ConcurrencyError.
 */
export class ScopedModelAdapter extends Adapter {
  readonly #manager: SqliteDatabaseManager
  readonly #tx: TransactionManager
  readonly #context: ExecutionContext

  constructor(options: { database: SqliteDatabaseManager; tx: TransactionManager; context: ExecutionContext }) {
    super(options.database.lucid)
    this.#manager = options.database
    this.#tx = options.tx
    this.#context = options.context
  }

  /** Modeli bu adapter'a bağlar; scope ve versiyon davranışı modele işlenir. */
  bind<M extends LucidModel>(Model: M, scope: DataScope): M {
    const bound = Model as BoundModel
    bound.boot()
    const scopeColumn = scope === 'company' ? 'company_id' : scope === 'user' ? 'user_id' : undefined
    const scopeAttribute = scopeColumn ? bound.$keys.columnsToAttributes.get(scopeColumn) : undefined
    if (scopeColumn && !scopeAttribute) {
      throw new InfrastructureError(`${bound.name}: ${scope} kapsamlı model "${scopeColumn}" kolonunu tanımlamalı.`)
    }
    const versioned = bound.$keys.columnsToAttributes.get('version') !== undefined
    Object.defineProperty(bound, '$atlasBinding', { value: { scope, scopeAttribute, scopeColumn, versioned }, configurable: true })
    bound.$adapter = this
    return Model
  }

  override modelConstructorClient(modelConstructor: LucidModel, options?: ModelAdapterOptions): QueryClientContract {
    if (options?.client) return options.client
    const uow = this.#tx.current()
    return uow ? uow.connection.client : this.#manager.reader().client
  }

  override query(modelConstructor: LucidModel, options?: ModelAdapterOptions) {
    const query = super.query(modelConstructor, options)
    const binding = bindingOf(modelConstructor)
    if (binding.scopeColumn) query.where(binding.scopeColumn, this.#scopeValue(binding))
    return query
  }

  override modelClient(instance: LucidRow): QueryClientContract {
    return instance.$trx ?? this.modelConstructorClient(instance.constructor as LucidModel, instance.$options)
  }

  override async insert(instance: LucidRow, attributes: ModelObject): Promise<void> {
    this.#tx.requireWritable()
    const binding = bindingOf(instance.constructor as LucidModel)
    if (binding.scopeColumn && binding.scopeAttribute) {
      const value = this.#scopeValue(binding)
      const current = (instance as unknown as Record<string, unknown>)[binding.scopeAttribute]
      if (current !== undefined && current !== null && current !== value) {
        throw new InfrastructureError(`${(instance.constructor as LucidModel).table}.${binding.scopeColumn} bağlam dışı bir değerle yazılamaz.`)
      }
      ;(instance as unknown as Record<string, unknown>)[binding.scopeAttribute] = value
      attributes[binding.scopeColumn] = value
    }
    if (binding.versioned && attributes.version === undefined) {
      ;(instance as unknown as Record<string, unknown>).version = 1
      attributes.version = 1
    }
    return super.insert(instance, attributes)
  }

  override async update(instance: LucidRow, dirty: ModelObject): Promise<void> {
    this.#tx.requireWritable()
    const Model = instance.constructor as LucidModel
    const binding = bindingOf(Model)
    if (binding.scopeColumn && binding.scopeColumn in dirty) {
      throw new InfrastructureError(`${Model.table}.${binding.scopeColumn} güncellenemez.`)
    }
    const query = this.#scopedInstanceQuery(instance, 'update')
    let expected: number | undefined
    if (binding.versioned) {
      if ('version' in dirty) throw new InfrastructureError(`${Model.table}.version elle güncellenemez.`)
      expected = Number(instance.$original.version)
      query.where('version', expected)
      dirty.version = expected + 1
    }
    const changes = Number(await query.update(dirty))
    if (changes === 0) {
      // Kayıt kapsamda yoksa (silinmiş ya da başka şirketin) çakışma değil, bulunamadı
      const exists = binding.versioned && (await this.#scopedInstanceQuery(instance, 'refresh').first()) !== null
      if (exists) {
        throw new ConcurrencyError(__('{table}: kayıt siz okuduktan sonra değiştirilmiş; yeniden yükleyip tekrar deneyin.', { table: Model.table }), {
          details: { expectedVersion: expected },
        })
      }
      throw new NotFoundError(__('{table}: kayıt bulunamadı.', { table: Model.table }))
    }
    if (binding.versioned) (instance as unknown as Record<string, unknown>).version = expected! + 1
  }

  override async delete(instance: LucidRow): Promise<void> {
    this.#tx.requireWritable()
    const changes = Number(await this.#scopedInstanceQuery(instance, 'delete').del())
    if (changes === 0) throw new NotFoundError(__('{table}: kayıt bulunamadı.', { table: (instance.constructor as LucidModel).table }))
  }

  override async refresh(instance: LucidRow): Promise<void> {
    const freshModelInstance = await this.#scopedInstanceQuery(instance, 'refresh').first()
    if (!freshModelInstance) throw new NotFoundError(__('{table}: kayıt bulunamadı.', { table: (instance.constructor as LucidModel).table }))
    instance.fill(freshModelInstance.$attributes)
    instance.$hydrateOriginals()
  }

  #scopedInstanceQuery(instance: LucidRow, action: 'update' | 'delete' | 'refresh') {
    const binding = bindingOf(instance.constructor as LucidModel)
    const query = instance.$getQueryFor(action, this.modelClient(instance))
    if (binding.scopeColumn) query.where(binding.scopeColumn, this.#scopeValue(binding))
    return query
  }

  #scopeValue(binding: ModelBinding): string {
    return binding.scope === 'company' ? this.#context.requireCompanyId() : this.#context.requirePrincipal().id
  }
}

function bindingOf(Model: LucidModel): ModelBinding {
  const binding = (Model as BoundModel).$atlasBinding
  if (!binding) throw new InfrastructureError(`${Model.name} bir Atlas veri kapsamına bağlanmamış (ctx.data.model()).`)
  return binding
}
