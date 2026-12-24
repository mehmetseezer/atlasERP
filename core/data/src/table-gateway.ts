import { ConcurrencyError, InfrastructureError, NotFoundError, ValidationError } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type { DatabaseQueryBuilderContract } from '@adonisjs/lucid/types/querybuilder'
import type { SqlValue } from './connection.ts'
import type { TransactionManager } from './unit-of-work.ts'

/** PDF 7.6: tablo veri kapsamları. */
export type DataScope = 'global' | 'company' | 'shared' | 'user'

export type Row = Record<string, SqlValue>
export type Where<R extends Row> = Partial<{ [K in keyof R]: R[K] }>

export interface FindOptions<R extends Row> {
  orderBy?: Array<[keyof R & string, 'asc' | 'desc']>
  limit?: number
  offset?: number
}

const IDENTIFIER = /^[a-z][a-z0-9_]*$/

function ident(name: string): string {
  if (!IDENTIFIER.test(name)) throw new InfrastructureError(`Geçersiz SQL tanımlayıcı: "${name}"`)
  return name
}

/**
 * Scoped Repository tabanı (PDF 3.5, 7.6), Lucid query builder üzerinde.
 * Company kapsamlı tablolarda: okumada company_id filtresi eklenir, yazmada
 * company_id Execution Context'ten atanır, company_id'siz UPDATE/DELETE
 * mümkün değildir; bağlam yoksa MissingCompanyContextError. Yazma yalnızca
 * aktif UoW içinde yapılır. Yalnızca eşitlik filtresi destekler; ham SQL
 * modüllere açılmaz.
 */
export class TableGateway<R extends Row = Row> {
  readonly table: string
  readonly scope: DataScope
  readonly #tx: TransactionManager
  readonly #context: ExecutionContext

  constructor(options: { table: string; scope: DataScope; tx: TransactionManager; context: ExecutionContext }) {
    ident(options.table)
    this.table = options.table
    this.scope = options.scope
    this.#tx = options.tx
    this.#context = options.context
  }

  async find(where: Where<R> = {}, options: FindOptions<R> = {}): Promise<R[]> {
    const query = this.#scoped(this.#tx.connectionForRead().client.query().from(this.table), where)
    for (const [column, direction] of options.orderBy ?? [])
      query.orderBy(colName(column), direction === 'desc' ? 'desc' : 'asc')
    if (options.limit !== undefined) query.limit(Math.trunc(options.limit))
    if (options.offset !== undefined) query.offset(Math.trunc(options.offset))
    return (await query) as R[]
  }

  async findOne(where: Where<R>): Promise<R | undefined> {
    return (await this.find(where, { limit: 1 }))[0]
  }

  async count(where: Where<R> = {}): Promise<number> {
    const query = this.#scoped(this.#tx.connectionForRead().client.query().from(this.table), where)
    const row = (await query.count('* as n').first()) as { n: number | string } | null
    return Number(row?.n ?? 0)
  }

  async insert(row: R): Promise<void> {
    const uow = this.#tx.requireWritable()
    const values: Row = { ...row, ...this.#scopeValues(row) }
    const columns = Object.keys(values)
    if (columns.length === 0) throw new ValidationError('Boş satır eklenemez.')
    for (const c of columns) ident(c)
    await uow.connection.client.insertQuery().table(this.table).insert(values)
  }

  async update(where: Where<R>, patch: Partial<R>): Promise<number> {
    const uow = this.#tx.requireWritable()
    this.#assertNoScopeColumns(patch)
    const columns = Object.keys(patch)
    if (columns.length === 0) return 0
    for (const c of columns) ident(c)
    if (Object.keys(where).length === 0 && this.scope !== 'company' && this.scope !== 'user') {
      throw new InfrastructureError('Koşulsuz UPDATE reddedildi.')
    }
    const query = this.#scoped(uow.connection.client.query().from(this.table), where)
    return Number(await query.update(patch as Row))
  }

  /**
   * Optimistic concurrency (PDF 7.3, 11.3): yalnızca `version` beklenen
   * değerdeyse günceller ve version'ı bir artırır. Kayıt yoksa NotFoundError,
   * başkası değiştirmişse ConcurrencyError. Yeni version'ı döner.
   */
  async updateVersioned(where: Where<R>, expectedVersion: number, patch: Partial<R>): Promise<number> {
    const uow = this.#tx.requireWritable()
    if (!Number.isSafeInteger(expectedVersion)) throw new ValidationError('version tam sayı olmalı.')
    if (Object.keys(where).length === 0) throw new InfrastructureError('Koşulsuz UPDATE reddedildi.')
    if ('version' in patch) throw new InfrastructureError(`${this.table}.version elle güncellenemez.`)
    this.#assertNoScopeColumns(patch)
    for (const c of Object.keys(patch)) ident(c)
    const query = this.#scoped(uow.connection.client.query().from(this.table), where).where('version', expectedVersion)
    const changes = Number(await query.update({ ...(patch as Row), version: expectedVersion + 1 }))
    if (changes === 0) {
      if ((await this.count(where)) === 0) throw new NotFoundError(`${this.table}: kayıt bulunamadı.`)
      throw new ConcurrencyError(
        `${this.table}: kayıt siz okuduktan sonra değiştirilmiş; yeniden yükleyip tekrar deneyin.`,
        {
          details: { expectedVersion },
        }
      )
    }
    if (changes > 1) throw new InfrastructureError(`${this.table}: versiyonlu güncelleme birden fazla satırı etkiledi.`)
    return expectedVersion + 1
  }

  /**
   * Satır kilidi soyutlaması (PDF 7.3): yazma UoW'u içinde okur. SQLite'ta
   * BEGIN IMMEDIATE zaten tek yazar kilidini tuttuğu için ek kilit gerekmez
   * (no-op); satır kilidi destekleyen dialect'te SELECT … FOR UPDATE kullanılır.
   */
  async lockForUpdate(where: Where<R>): Promise<R | undefined> {
    const uow = this.#tx.requireWritable()
    if (Object.keys(where).length === 0) throw new InfrastructureError('Koşulsuz kilit reddedildi.')
    const query = this.#scoped(uow.connection.client.query().from(this.table), where).limit(1)
    if (this.#tx.dialect.capabilities.supportsRowLock) query.forUpdate()
    return ((await query) as R[])[0]
  }

  async delete(where: Where<R>): Promise<number> {
    const uow = this.#tx.requireWritable()
    if (Object.keys(where).length === 0) throw new InfrastructureError('Koşulsuz DELETE reddedildi.')
    const query = this.#scoped(uow.connection.client.query().from(this.table), where)
    try {
      return Number(await query.del())
    } catch (error) {
      // Bağlı kayıt (foreign key) hatası handler'a ConflictError olarak ulaşır; anlaşılır iletiye çevrilebilir.
      throw this.#tx.dialect.mapError(error)
    }
  }

  #scopeColumn(): string | undefined {
    if (this.scope === 'company') return 'company_id'
    if (this.scope === 'user') return 'user_id'
    return undefined
  }

  #scopeValue(): string {
    return this.scope === 'company' ? this.#context.requireCompanyId() : this.#context.requirePrincipal().id
  }

  #scopeValues(row: Row): Row {
    const column = this.#scopeColumn()
    if (!column) return {}
    const value = this.#scopeValue()
    if (row[column] !== undefined && row[column] !== value) {
      throw new InfrastructureError(`${this.table}.${column} bağlam dışı bir değerle yazılamaz.`)
    }
    return { [column]: value }
  }

  #assertNoScopeColumns(patch: Partial<R>): void {
    const column = this.#scopeColumn()
    if (column && column in patch) throw new InfrastructureError(`${this.table}.${column} güncellenemez.`)
  }

  #scoped(query: DatabaseQueryBuilderContract, where: Where<R>): DatabaseQueryBuilderContract {
    const column = this.#scopeColumn()
    if (column) {
      if (column in where) throw new InfrastructureError(`${column} filtresi bağlamdan gelir; elle verilemez.`)
      query.where(column, this.#scopeValue())
    }
    for (const [key, value] of Object.entries(where)) {
      if (value === undefined) continue
      ident(key)
      if (value === null) query.whereNull(key)
      else query.where(key, value as string | number)
    }
    return query
  }
}

function colName(column: string): string {
  ident(column)
  return column
}
