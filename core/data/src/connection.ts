import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'

export type SqlValue = string | number | bigint | null | Buffer
export type SqlParams = readonly SqlValue[]

export interface RunResult {
  readonly changes: number
}

export type LucidClient = QueryClientContract | TransactionClientContract

/**
 * Core altyapısının (outbox, oturum, migration kaydı) kullandığı minimal,
 * asenkron SQL yüzeyi. Lucid sorgu istemcisinin üzerindedir; modüller buna
 * değil, kapsamlı tablo/model erişimine bağlanır (PDF 7.6: ham SQL yalnızca
 * Core altyapısında ve migration'larda).
 */
export interface SqlConnection {
  readonly readOnly: boolean
  /** Lucid sorgu istemcisi (query builder, model sorguları ve schema builder için). */
  readonly client: LucidClient
  run(sql: string, params?: SqlParams): Promise<RunResult>
  get<T = Record<string, unknown>>(sql: string, params?: SqlParams): Promise<T | undefined>
  all<T = Record<string, unknown>>(sql: string, params?: SqlParams): Promise<T[]>
  /** Parametresiz, çok ifadeli SQL betiği (şema adımları, testler); ifadeler sırayla çalışır. */
  exec(sql: string): Promise<void>
}

export class LucidConnection implements SqlConnection {
  readonly client: LucidClient
  readonly readOnly: boolean

  constructor(client: LucidClient, readOnly: boolean) {
    this.client = client
    this.readOnly = readOnly
  }

  async run(sql: string, params: SqlParams = []): Promise<RunResult> {
    const result = (await this.client.rawQuery(sql, params as SqlValue[] as never)) as unknown
    if (Array.isArray(result)) return { changes: 0 }
    return { changes: Number((result as { changes?: number } | undefined)?.changes ?? 0) }
  }

  async exec(sql: string): Promise<void> {
    for (const statement of splitStatements(sql)) await this.client.rawQuery(statement)
  }

  async get<T>(sql: string, params: SqlParams = []): Promise<T | undefined> {
    return (await this.all<T>(sql, params))[0]
  }

  async all<T>(sql: string, params: SqlParams = []): Promise<T[]> {
    const result = (await this.client.rawQuery(sql, params as SqlValue[] as never)) as unknown
    return Array.isArray(result) ? (result as T[]) : []
  }
}

/**
 * Çok ifadeli SQL metnini ifadelere böler (metin sabitleri, tırnaklı adlar ve
 * yorumlar korunur). Sürücü tek seferde yalnızca bir ifade çalıştırır.
 */
export function splitStatements(sql: string): string[] {
  const statements: string[] = []
  let current = ''
  let i = 0
  while (i < sql.length) {
    const ch = sql[i]!
    const next = sql[i + 1]
    if (ch === '-' && next === '-') {
      const end = sql.indexOf('\n', i)
      i = end === -1 ? sql.length : end + 1
      current += '\n'
      continue
    }
    if (ch === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2)
      i = end === -1 ? sql.length : end + 2
      current += ' '
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      let j = i + 1
      while (j < sql.length) {
        if (sql[j] === ch) {
          if (sql[j + 1] === ch) j += 2
          else break
        } else j++
      }
      current += sql.slice(i, j + 1)
      i = j + 1
      continue
    }
    if (ch === ';') {
      // Tetikleyici gövdesindeki (BEGIN … END) noktalı virgüller ifadeyi bölmez.
      if (/^\s*CREATE\s+(?:TEMP(?:ORARY)?\s+)?TRIGGER\b/i.test(current) && !/\bEND\s*$/i.test(current)) {
        current += ch
        i++
        continue
      }
      if (current.trim()) statements.push(current.trim())
      current = ''
      i++
      continue
    }
    current += ch
    i++
  }
  if (current.trim()) statements.push(current.trim())
  return statements
}
