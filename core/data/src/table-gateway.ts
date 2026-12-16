import { ConcurrencyError, InfrastructureError, NotFoundError, ValidationError } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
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
  return `"${name}"`
}

/**
 * Scoped Repository tabanı (PDF 3.5, 7.6). Company kapsamlı tablolarda:
 * okumada company_id filtresi eklenir, yazmada company_id Execution
 * Context'ten atanır, company_id'siz UPDATE/DELETE mümkün değildir; bağlam
 * yoksa MissingCompanyContextError. Yazma yalnızca aktif UoW içinde yapılır.
 * Yalnızca eşitlik filtresi destekler; ham SQL modüllere açılmaz.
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

  find(where: Where<R> = {}, options: FindOptions<R> = {}): R[] {
    const { clause, params } = this.#where(where)
    let sql = `SELECT * FROM ${ident(this.table)}${clause}`
    if (options.orderBy?.length) {
      sql += ' ORDER BY ' + options.orderBy.map(([c, d]) => `${ident(c)} ${d === 'desc' ? 'DESC' : 'ASC'}`).join(', ')
    }
    if (options.limit !== undefined) {
      sql += ' LIMIT ?'
      params.push(Math.trunc(options.limit))
      if (options.offset !== undefined) {
        sql += ' OFFSET ?'
        params.push(Math.trunc(options.offset))
      }
    }
    return this.#tx.connectionForRead().all<R>(sql, params)
  }

  findOne(where: Where<R>): R | undefined {
    return this.find(where, { limit: 1 })[0]
  }

  count(where: Where<R> = {}): number {
    const { clause, params } = this.#where(where)
    const row = this.#tx.connectionForRead().get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM ${ident(this.table)}${clause}`,
      params
    )
    return row?.n ?? 0
  }

  insert(row: R): void {
    const uow = this.#tx.requireWritable()
    const values: Row = { ...row, ...this.#scopeValues(row) }
    const columns = Object.keys(values)
    if (columns.length === 0) throw new ValidationError('Boş satır eklenemez.')
    uow.connection.run(
      `INSERT INTO ${ident(this.table)} (${columns.map(ident).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
      columns.map((c) => values[c] as SqlValue)
    )
  }

  update(where: Where<R>, patch: Partial<R>): number {
    const uow = this.#tx.requireWritable()
    this.#assertNoScopeColumns(patch)
    const columns = Object.keys(patch)
    if (columns.length === 0) return 0
    if (Object.keys(where).length === 0 && this.scope !== 'company' && this.scope !== 'user') {
      throw new InfrastructureError('Koşulsuz UPDATE reddedildi.')
    }
    const { clause, params } = this.#where(where)
    return uow.connection.run(
      `UPDATE ${ident(this.table)} SET ${columns.map((c) => `${ident(c)} = ?`).join(', ')}${clause}`,
      [...columns.map((c) => patch[c] as SqlValue), ...params]
    ).changes
  }

  /**
   * Optimistic concurrency (PDF 7.3, 11.3): yalnızca `version` beklenen
   * değerdeyse günceller ve version'ı bir artırır. Kayıt yoksa NotFoundError,
   * başkası değiştirmişse ConcurrencyError. Yeni version'ı döner.
   */
  updateVersioned(where: Where<R>, expectedVersion: number, patch: Partial<R>): number {
    const uow = this.#tx.requireWritable()
    if (!Number.isSafeInteger(expectedVersion)) throw new ValidationError('version tam sayı olmalı.')
    if (Object.keys(where).length === 0) throw new InfrastructureError('Koşulsuz UPDATE reddedildi.')
    if ('version' in patch) throw new InfrastructureError(`${this.table}.version elle güncellenemez.`)
    this.#assertNoScopeColumns(patch)
    const columns = Object.keys(patch)
    const { clause, params } = this.#where(where)
    const sets = [...columns.map((c) => `${ident(c)} = ?`), '"version" = "version" + 1']
    const changes = uow.connection.run(
      `UPDATE ${ident(this.table)} SET ${sets.join(', ')}${clause} AND "version" = ?`,
      [...columns.map((c) => patch[c] as SqlValue), ...params, expectedVersion]
    ).changes
    if (changes === 0) {
      if (this.count(where) === 0) throw new NotFoundError(`${this.table}: kayıt bulunamadı.`)
      throw new ConcurrencyError(`${this.table}: kayıt siz okuduktan sonra değiştirilmiş; yeniden yükleyip tekrar deneyin.`, {
        details: { expectedVersion },
      })
    }
    if (changes > 1) throw new InfrastructureError(`${this.table}: versiyonlu güncelleme birden fazla satırı etkiledi.`)
    return expectedVersion + 1
  }

  /**
   * Satır kilidi soyutlaması (PDF 7.3): yazma UoW'u içinde okur. SQLite'ta
   * BEGIN IMMEDIATE zaten tek yazar kilidini tuttuğu için ek kilit gerekmez
   * (no-op); satır kilidi destekleyen dialect'te SELECT … FOR UPDATE kullanılır.
   */
  lockForUpdate(where: Where<R>): R | undefined {
    const uow = this.#tx.requireWritable()
    if (Object.keys(where).length === 0) throw new InfrastructureError('Koşulsuz kilit reddedildi.')
    const { clause, params } = this.#where(where)
    const forUpdate = this.#tx.dialect.capabilities.supportsRowLock ? ' FOR UPDATE' : ''
    return uow.connection.get<R>(`SELECT * FROM ${ident(this.table)}${clause} LIMIT 1${forUpdate}`, params)
  }

  delete(where: Where<R>): number {
    const uow = this.#tx.requireWritable()
    if (Object.keys(where).length === 0) throw new InfrastructureError('Koşulsuz DELETE reddedildi.')
    const { clause, params } = this.#where(where)
    return uow.connection.run(`DELETE FROM ${ident(this.table)}${clause}`, params).changes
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

  #where(where: Where<R>): { clause: string; params: SqlValue[] } {
    const parts: string[] = []
    const params: SqlValue[] = []
    const column = this.#scopeColumn()
    if (column) {
      if (column in where) throw new InfrastructureError(`${column} filtresi bağlamdan gelir; elle verilemez.`)
      parts.push(`${ident(column)} = ?`)
      params.push(this.#scopeValue())
    }
    for (const [key, value] of Object.entries(where)) {
      if (value === undefined) continue
      if (value === null) parts.push(`${ident(key)} IS NULL`)
      else {
        parts.push(`${ident(key)} = ?`)
        params.push(value as SqlValue)
      }
    }
    return { clause: parts.length ? ` WHERE ${parts.join(' AND ')}` : '', params }
  }
}
