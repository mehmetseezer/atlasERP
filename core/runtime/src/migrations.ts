import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ValidationError, type ValidationIssue } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import { checkPortability, type TransactionManager } from '@atlas/core-data'
import type { ModuleManifest } from '@atlas/sdk'

export interface MigrationFile {
  readonly name: string
  readonly path: string
  readonly sql: string
  readonly checksum: string
}

/**
 * Geçici, dosya tabanlı migration yürütücüsü (PDF 5.5). Modülün
 * infrastructure/migrations/*.sql dosyaları ad sırasıyla, her biri kendi
 * transaction'ında çalışır ve core_migrations'ta modül adıyla izlenir.
 * Yalnızca ileri yönlüdür. Aşama 4'te Knex/Lucid schema builder tabanlı
 * MigrationRegistry ile değiştirilecektir; sahiplik ve sıra kuralları aynı kalır.
 */
export class MigrationRunner {
  readonly #tx: TransactionManager
  readonly #context: ExecutionContext

  constructor(options: { tx: TransactionManager; context: ExecutionContext }) {
    this.#tx = options.tx
    this.#context = options.context
  }

  static filesOf(moduleDir: string): MigrationFile[] {
    const dir = join(moduleDir, 'infrastructure', 'migrations')
    if (!existsSync(dir)) return []
    return readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map((name) => {
        const path = join(dir, name)
        const sql = readFileSync(path, 'utf8')
        return { name, path, sql, checksum: createHash('sha256').update(sql).digest('hex') }
      })
  }

  /**
   * Başka modülün tablosuna dokunan ifadeleri yakalar (PDF 5.5, 5.7). Modüller
   * arası foreign key (REFERENCES) otomatik yasak değildir; ADR ile karara
   * bağlanır (PDF 7.5), bu yüzden burada engellenmez.
   */
  static ownershipIssues(manifest: ModuleManifest, files: readonly MigrationFile[]): ValidationIssue[] {
    const issues: ValidationIssue[] = []
    const prefix = manifest.data.tablePrefix
    const patterns = [
      /\b(?:CREATE|ALTER|DROP)\s+(?:TEMP(?:ORARY)?\s+)?TABLE\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?["`[]?([A-Za-z_][\w]*)/gi,
      /\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?["`[]?[\w]+["`\]]?\s+ON\s+["`[]?([A-Za-z_][\w]*)/gi,
      /\b(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE|DELETE\s+FROM)\s+["`[]?([A-Za-z_][\w]*)/gi,
    ]
    for (const file of files) {
      const sql = file.sql.replace(/--.*$/gm, '')
      for (const pattern of patterns) {
        for (const match of sql.matchAll(pattern)) {
          const table = match[1]!.toLowerCase()
          if (!table.startsWith(prefix)) {
            issues.push({ path: `migrations/${file.name}`, message: `başka modülün tablosuna dokunuyor: ${table}` })
          }
        }
      }
    }
    return issues
  }

  /** PDF 7.3: SQLite'a özgü, PostgreSQL'e taşınamayan yapılar. */
  static portabilityIssues(files: readonly MigrationFile[]): ValidationIssue[] {
    return files.flatMap((file) =>
      checkPortability(file.sql).map((issue) => ({
        path: `migrations/${file.name}:${issue.line}`,
        message: `${issue.rule}: ${issue.message} (${issue.excerpt})`,
      }))
    )
  }

  applied(moduleId: string): Map<string, string> {
    const rows = this.#tx
      .connectionForRead()
      .all<{ name: string; checksum: string }>('SELECT name, checksum FROM core_migrations WHERE module_id = ?', [moduleId])
    return new Map(rows.map((r) => [r.name, r.checksum]))
  }

  pending(manifest: ModuleManifest, moduleDir: string): MigrationFile[] {
    const applied = this.applied(manifest.id)
    const files = MigrationRunner.filesOf(moduleDir)
    for (const file of files) {
      const checksum = applied.get(file.name)
      if (checksum && checksum !== file.checksum) {
        throw new ValidationError(
          `${manifest.id}: uygulanmış migration değiştirilmiş (${file.name}). Düzeltme yeni bir ileri migration ile yapılır.`
        )
      }
    }
    return files.filter((f) => !applied.has(f.name))
  }

  async run(manifest: ModuleManifest, moduleDir: string): Promise<string[]> {
    const files = MigrationRunner.filesOf(moduleDir)
    if (files.length > 0 && !manifest.capabilities.includes('migrations')) {
      throw new ValidationError(`${manifest.id}: migration dosyaları var ama "migrations" kabiliyeti bildirilmemiş.`)
    }
    const ownership = MigrationRunner.ownershipIssues(manifest, files)
    if (ownership.length > 0) {
      throw new ValidationError(`${manifest.id}: migration sahiplik ihlali`, ownership)
    }
    const portability = MigrationRunner.portabilityIssues(files)
    if (portability.length > 0) {
      throw new ValidationError(`${manifest.id}: migration taşınabilirlik ihlali (PDF 7.3)`, portability)
    }
    const applied: string[] = []
    for (const file of this.pending(manifest, moduleDir)) {
      await this.#tx.transaction((uow) => {
        uow.connection.exec(file.sql)
        uow.connection.run('INSERT INTO core_migrations (module_id, name, checksum, applied_at) VALUES (?, ?, ?, ?)', [
          manifest.id,
          file.name,
          file.checksum,
          this.#context.now().toISOString(),
        ])
      })
      applied.push(file.name)
    }
    this.assertSchema(manifest)
    return applied
  }

  /**
   * Bildirilen tablolar var mı; company kapsamlı tablolarda company_id NOT NULL
   * ve company_id ile başlayan bir indeks var mı (PDF 5.7, 7.6 şema kuralı).
   */
  assertSchema(manifest: ModuleManifest): void {
    const connection = this.#tx.connectionForRead()
    const issues: ValidationIssue[] = []
    for (const table of manifest.data.tables) {
      const columns = connection.all<{ name: string; notnull: number }>(`PRAGMA table_info("${table.name}")`)
      if (columns.length === 0) {
        issues.push({ path: `data.tables.${table.name}`, message: 'tablo migration’larla oluşturulmamış' })
        continue
      }
      if (table.scope === 'company') {
        const companyColumn = columns.find((c) => c.name === 'company_id')
        if (!companyColumn || companyColumn.notnull !== 1) {
          issues.push({ path: `data.tables.${table.name}`, message: 'company_id NOT NULL kolonu zorunlu' })
        }
        const indexes = connection.all<{ name: string }>(`PRAGMA index_list("${table.name}")`)
        const hasCompanyIndex = indexes.some((index) => {
          const first = connection.get<{ name: string }>(`PRAGMA index_info("${index.name}")`)
          return first?.name === 'company_id'
        })
        if (!hasCompanyIndex) issues.push({ path: `data.tables.${table.name}`, message: 'company_id ile başlayan indeks zorunlu' })
      }
    }
    if (issues.length > 0) throw new ValidationError(`${manifest.id}: şema kuralları ihlal edildi`, issues)
  }
}

