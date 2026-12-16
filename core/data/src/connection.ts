import type BetterSqlite3 from 'better-sqlite3'

export type SqlValue = string | number | bigint | null | Buffer
export type SqlParams = readonly SqlValue[] | Readonly<Record<string, SqlValue>>

export interface RunResult {
  readonly changes: number
}

/**
 * Sürücüden bağımsız minimal SQL bağlantı yüzeyi. Faz B'de PostgreSQL
 * adapter'ı aynı yüzeyi uygular (PDF 7.4).
 */
export interface SqlConnection {
  readonly readOnly: boolean
  run(sql: string, params?: SqlParams): RunResult
  get<T = Record<string, unknown>>(sql: string, params?: SqlParams): T | undefined
  all<T = Record<string, unknown>>(sql: string, params?: SqlParams): T[]
  exec(sql: string): void
}

export class BetterSqliteConnection implements SqlConnection {
  readonly raw: BetterSqlite3.Database
  readonly readOnly: boolean
  readonly #statements = new Map<string, BetterSqlite3.Statement>()

  constructor(raw: BetterSqlite3.Database) {
    this.raw = raw
    this.readOnly = raw.readonly
  }

  run(sql: string, params: SqlParams = []): RunResult {
    const info = bind(this.#prepare(sql), params, 'run') as BetterSqlite3.RunResult
    return { changes: info.changes }
  }

  get<T>(sql: string, params: SqlParams = []): T | undefined {
    return bind(this.#prepare(sql), params, 'get') as T | undefined
  }

  all<T>(sql: string, params: SqlParams = []): T[] {
    return bind(this.#prepare(sql), params, 'all') as T[]
  }

  exec(sql: string): void {
    this.raw.exec(sql)
  }

  #prepare(sql: string): BetterSqlite3.Statement {
    let statement = this.#statements.get(sql)
    if (!statement) {
      statement = this.raw.prepare(sql)
      if (this.#statements.size > 500) this.#statements.clear()
      this.#statements.set(sql, statement)
    }
    return statement
  }
}

function bind(statement: BetterSqlite3.Statement, params: SqlParams, method: 'run' | 'get' | 'all'): unknown {
  return Array.isArray(params) ? statement[method](...params) : statement[method](params)
}
