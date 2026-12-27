import { ConcurrencyError, InfrastructureError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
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

export type Condition<V> = V | { readonly in: readonly V[] } | { readonly notIn: readonly V[] } | { readonly not: V } | { readonly from?: V; readonly before?: V } | { readonly startsWith: string }
export type Filter<R extends Row> = { readonly [K in keyof R]?: Condition<R[K]> }
export interface SelectQuery<R extends Row> {
  readonly where?: Filter<R>
  /** Her gruptan en az bir süzgeç tutmalı */
  readonly anyOf?: ReadonlyArray<ReadonlyArray<Filter<R>>>
  readonly orderBy?: ReadonlyArray<readonly [keyof R & string, 'asc' | 'desc', 'text'?]>
  readonly limit?: number
  readonly offset?: number
}

/** Şifreli kolonların kapısı: değer kayda ve kolona bağlı şifrelenir (PDF 8.9). */
export interface ColumnSeal {
  readonly keyPrefix: string
  seal(value: string, field: string): string
  open(value: string, field: string): string
  index(value: string, field: string): string
}
/** Şifreli kolon → varsa eşitlik araması için kör indeks kolonu */
export type SealedColumns = Readonly<Record<string, { readonly index?: string }>>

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
 * aktif UoW içinde yapılır. Yazma ve `find` yalnızca eşitlik filtresi alır;
 * `select` liste koşullarını ekler. Ham SQL modüllere açılmaz.
 * Şifreli kolonlar yazarken şifrelenir, okurken açılır; modül hep açık değeri görür. Bu kolonlarda yalnızca
 * tam eşitlik aranabilir (kör indeksle); sıralama ve ön ek araması hata verir.
 */
export class TableGateway<R extends Row = Row> {
  readonly table: string
  readonly scope: DataScope
  readonly #tx: TransactionManager
  readonly #context: ExecutionContext
  readonly #sealed: SealedColumns
  readonly #seal: ColumnSeal | undefined

  constructor(options: {
    table: string
    scope: DataScope
    tx: TransactionManager
    context: ExecutionContext
    sealed?: { readonly columns: SealedColumns; readonly seal: ColumnSeal }
  }) {
    ident(options.table)
    this.table = options.table
    this.scope = options.scope
    this.#tx = options.tx
    this.#context = options.context
    this.#sealed = options.sealed?.columns ?? {}
    this.#seal = options.sealed?.seal
    for (const [column, { index }] of Object.entries(this.#sealed)) {
      ident(column)
      if (index) ident(index)
    }
  }

  async find(where: Where<R> = {}, options: FindOptions<R> = {}): Promise<R[]> {
    const query = this.#scoped(this.#tx.connectionForRead().client.query().from(this.table), where)
    for (const [column, direction] of options.orderBy ?? [])
      query.orderBy(this.#sortable(column), direction === 'desc' ? 'desc' : 'asc')
    if (options.limit !== undefined) query.limit(Math.trunc(options.limit))
    if (options.offset !== undefined) query.offset(Math.trunc(options.offset))
    return this.#opened(await query)
  }

  async findOne(where: Where<R>): Promise<R | undefined> {
    return (await this.find(where, { limit: 1 }))[0]
  }

  async count(where: Where<R> = {}): Promise<number> {
    const query = this.#scoped(this.#tx.connectionForRead().client.query().from(this.table), where)
    const row = (await query.count('* as n').first()) as { n: number | string } | null
    return Number(row?.n ?? 0)
  }

  async select(query: SelectQuery<R>): Promise<R[]> {
    const q = this.#selected(query)
    for (const [column, direction, kind] of query.orderBy ?? []) {
      const dir = direction === 'desc' ? 'desc' : 'asc'
      if (kind === 'text') q.orderByRaw(`${this.#tx.dialect.textOrder(this.#sortable(column))} ${dir}`)
      else q.orderBy(this.#sortable(column), dir)
    }
    if (query.limit !== undefined) q.limit(Math.trunc(query.limit))
    if (query.offset !== undefined) q.offset(Math.trunc(query.offset))
    return this.#opened(await q)
  }

  async total(query: SelectQuery<R>): Promise<number> {
    const row = (await this.#selected(query).count('* as n').first()) as { n: number | string } | null
    return Number(row?.n ?? 0)
  }

  async insert(row: R): Promise<void> {
    const uow = this.#tx.requireWritable()
    const values: Row = this.#sealedValues({ ...row, ...this.#scopeValues(row) }, row.id)
    const columns = Object.keys(values)
    if (columns.length === 0) throw new ValidationError(__('Boş satır eklenemez.'))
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
    return Number(await query.update(this.#sealedValues(patch as Row, where.id)))
  }

  /**
   * Optimistic concurrency (PDF 7.3, 11.3): yalnızca `version` beklenen
   * değerdeyse günceller ve version'ı bir artırır. Kayıt yoksa NotFoundError,
   * başkası değiştirmişse ConcurrencyError. Yeni version'ı döner.
   */
  async updateVersioned(where: Where<R>, expectedVersion: number, patch: Partial<R>): Promise<number> {
    const uow = this.#tx.requireWritable()
    if (!Number.isSafeInteger(expectedVersion)) throw new ValidationError(__('version tam sayı olmalı.'))
    if (Object.keys(where).length === 0) throw new InfrastructureError('Koşulsuz UPDATE reddedildi.')
    if ('version' in patch) throw new InfrastructureError(`${this.table}.version elle güncellenemez.`)
    this.#assertNoScopeColumns(patch)
    for (const c of Object.keys(patch)) ident(c)
    const query = this.#scoped(uow.connection.client.query().from(this.table), where).where('version', expectedVersion)
    const changes = Number(await query.update({ ...this.#sealedValues(patch as Row, where.id), version: expectedVersion + 1 }))
    if (changes === 0) {
      if ((await this.count(where)) === 0) throw new NotFoundError(__('{table}: kayıt bulunamadı.', { table: this.table }))
      throw new ConcurrencyError(
        __('{table}: kayıt siz okuduktan sonra değiştirilmiş; yeniden yükleyip tekrar deneyin.', { table: this.table }),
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
    return this.#opened(await query)[0]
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

  /**
   * Açık metin kalmış ya da eski anahtarla şifrelenmiş değerleri etkin anahtarla yazar, kör indeksi yeniler.
   * Bütün şirketleri kapsar; modül açılırken çalışır. Değişen satır sayısını döner.
   */
  async reseal(): Promise<number> {
    const seal = this.#seal
    const columns = Object.keys(this.#sealed)
    if (!seal || columns.length === 0) return 0
    const names = columns.flatMap((c) => [c, ...(this.#sealed[c]!.index ? [this.#sealed[c]!.index!] : [])])
    const prefix = seal.keyPrefix
    const sql = `SELECT id, ${names.join(', ')} FROM ${this.table} WHERE ${columns.map((c) => `(${c} <> '' AND substr(${c}, 1, ${prefix.length}) <> ?)`).join(' OR ')}`
    const bindings = columns.map(() => prefix)
    if (!(await this.#tx.connectionForRead().get(`${sql} LIMIT 1`, bindings))) return 0
    return this.#tx.transaction(async (uow) => {
      const rows = await uow.connection.all<Row>(sql, bindings)
      for (const row of rows) {
        const open = this.#opened([row])[0]!
        const values = this.#sealedValues(Object.fromEntries(columns.map((c) => [c, open[c] ?? null])), row.id)
        await uow.connection.client.query().from(this.table).where('id', row.id as string).update(values)
      }
      return rows.length
    })
  }

  #field(column: string, id: SqlValue | undefined): string {
    if (typeof id !== 'string' || !id) throw new InfrastructureError(`${this.table}.${column} şifrelidir; yazarken kaydın id değeri verilmeli.`)
    return `${this.table}.${column}:${id}`
  }

  #sealedValues(values: Row, id: SqlValue | undefined): Row {
    const out: Row = { ...values }
    for (const [column, { index }] of Object.entries(this.#sealed)) {
      const value = values[column]
      if (value === undefined) continue
      out[column] = typeof value === 'string' && value ? this.#seal!.seal(value, this.#field(column, id)) : value
      if (index) out[index] = this.#indexOf(column, value)
    }
    return out
  }

  /** Değer ilk okunduğunda çözülür: kolona bakmayan toplu okumalar şifre çözme bedeli ödemez. */
  #opened(rows: unknown): R[] {
    const sealed = Object.entries(this.#sealed)
    if (sealed.length)
      for (const row of rows as Row[])
        for (const [column, { index }] of sealed) {
          const value = row[column]
          if (typeof value === 'string' && value) {
            const field = this.#field(column, row.id)
            let plain: SqlValue | undefined
            Object.defineProperty(row, column, {
              enumerable: true,
              configurable: true,
              get: () => (plain ??= this.#seal!.open(value, field)),
              set: (next: SqlValue) => void (plain = next),
            })
          }
          if (index) delete row[index]
        }
    return rows as R[]
  }

  #indexOf(column: string, value: SqlValue): string | null {
    return typeof value === 'string' && value ? this.#seal!.index(value, `${this.table}.${column}`) : null
  }

  /** Eşitlik koşulu; şifreli kolonda kör indekse çevrilir. */
  #equal(column: string, value: SqlValue): [string, SqlValue] {
    ident(column)
    if (!(column in this.#sealed)) return [column, value]
    const { index } = this.#sealed[column]!
    if (!index) throw new InfrastructureError(`${this.table}.${column} şifrelidir; aranamaz.`)
    return [index, this.#indexOf(column, value)]
  }

  #sortable(column: string): string {
    if (column in this.#sealed) throw new InfrastructureError(`${this.table}.${column} şifrelidir; sıralanamaz.`)
    return ident(column)
  }

  #selected({ where = {}, anyOf = [] }: SelectQuery<R>): DatabaseQueryBuilderContract {
    const query = this.#scoped(this.#tx.connectionForRead().client.query().from(this.table), {})
    this.#filter(query, where)
    for (const group of anyOf)
      query.where((outer) => {
        if (!group.length) outer.whereRaw('1 = 0')
        for (const filter of group) outer.orWhere((inner) => this.#filter(inner, filter))
      })
    return query
  }

  #filter(query: DatabaseQueryBuilderContract, filter: Filter<R>): void {
    const scope = this.#scopeColumn()
    // Boş süzgeç "hepsi" demektir; boş bırakılan grup SQL'e hiç yazılmadığı için açıkça belirtilir.
    query.whereRaw('1 = 1')
    for (const [column, condition] of Object.entries(filter) as Array<[string, Condition<SqlValue> | undefined]>) {
      if (condition === undefined) continue
      ident(column)
      if (column === scope) throw new InfrastructureError(`${column} filtresi bağlamdan gelir; elle verilemez.`)
      if (condition === null || typeof condition !== 'object' || Buffer.isBuffer(condition)) {
        const [name, value] = this.#equal(column, condition as SqlValue)
        if (value === null) query.whereNull(name)
        else query.where(name, value as string | number)
      } else if (column in this.#sealed) throw new InfrastructureError(`${this.table}.${column} şifrelidir; yalnızca tam değerle aranır.`)
      else if ('startsWith' in condition) {
        const { sql, bindings } = this.#tx.dialect.startsWith(column, condition.startsWith)
        query.whereRaw(sql, bindings)
      } else if ('in' in condition) {
        const { sql, bindings } = this.#tx.dialect.inList(column, condition.in as Array<string | number>)
        query.whereRaw(sql, bindings)
      } else if ('notIn' in condition) {
        const { sql, bindings } = this.#tx.dialect.inList(column, condition.notIn as Array<string | number>)
        query.where((q) => void q.whereNull(column).orWhereRaw(`NOT (${sql})`, bindings))
      } else if (!('not' in condition)) {
        if (condition.from !== undefined) query.where(column, '>=', condition.from as string | number)
        if (condition.before !== undefined) query.where(column, '<', condition.before as string | number)
      } else if (condition.not === null) query.whereNotNull(column)
      // SQL'de NULL <> x bilinmezdir; "eşit değil" boş değeri de kapsar.
      else query.where((q) => void q.whereNot(column, condition.not as string | number).orWhereNull(column))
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
      const [name, wanted] = this.#equal(key, value as SqlValue)
      if (wanted === null) query.whereNull(name)
      else query.where(name, wanted as string | number)
    }
    return query
  }
}
