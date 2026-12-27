import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ValidationError, type ValidationIssue, __ } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import { checkPortability, splitStatements, type TransactionManager, type UnitOfWork } from '@atlas/core-data'
import { isMigrationDefinition, type MigrationSchema, type ModuleManifest } from '@atlas/sdk'

export interface MigrationFile {
  readonly name: string
  readonly path: string
  /** 'sql': ham DDL dosyası; 'builder': Knex schema builder ile yazılmış TS/JS modülü (PDF 7.3). */
  readonly kind: 'sql' | 'builder'
  /** Dosya içeriği (sql için çalıştırılacak metin; builder için kaynak kod). */
  readonly sql: string
  readonly checksum: string
}

const MIGRATION_FILE = /\.(sql|ts|mts|mjs|js)$/
const SCHEMA_METHODS = ['createTable', 'alterTable', 'dropTable', 'dropTableIfExists', 'renameTable', 'hasTable', 'hasColumn'] as const

/**
 * Modül migration yürütücüsü (PDF 5.5). infrastructure/migrations altındaki
 * dosyalar ad sırasıyla, her biri kendi transaction'ında çalışır ve
 * core_migrations'ta modül adıyla izlenir. İki biçim desteklenir: Knex schema
 * builder ile yazılmış TS modülü (defineMigration, önerilen; PDF 7.3) ve ham
 * .sql dosyası. Yalnızca ileri yönlüdür; uygulanmış dosya değiştirilemez.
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
      .filter((f) => MIGRATION_FILE.test(f) && !f.endsWith('.d.ts'))
      .sort()
      .map((name) => {
        const path = join(dir, name)
        const sql = readFileSync(path, 'utf8')
        const kind = name.endsWith('.sql') ? ('sql' as const) : ('builder' as const)
        return { name, path, kind, sql, checksum: createHash('sha256').update(sql).digest('hex') }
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
      if (file.kind !== 'sql') continue // builder migration'larında tablo adları çalışma anında denetlenir
      const sql = file.sql.replace(/--.*$/gm, '')
      for (const pattern of patterns) {
        for (const match of sql.matchAll(pattern)) {
          const table = match[1]!.toLowerCase()
          if (!table.startsWith(prefix)) {
            issues.push({ path: `migrations/${file.name}`, message: __('başka modülün tablosuna dokunuyor: {table}', { table }) })
          }
        }
      }
    }
    return issues
  }

  /** PDF 7.3: SQLite'a özgü, PostgreSQL'e taşınamayan yapılar. */
  static portabilityIssues(files: readonly MigrationFile[]): ValidationIssue[] {
    return files.filter((f) => f.kind === 'sql').flatMap((file) =>
      checkPortability(file.sql).map((issue) => ({
        path: `migrations/${file.name}:${issue.line}`,
        message: `${issue.rule}: ${issue.message} (${issue.excerpt})`,
      }))
    )
  }

  async applied(moduleId: string): Promise<Map<string, string>> {
    const rows = await this.#tx
      .connectionForRead()
      .all<{ name: string; checksum: string }>('SELECT name, checksum FROM core_migrations WHERE module_id = ?', [moduleId])
    return new Map(rows.map((r) => [r.name, r.checksum]))
  }

  async pending(manifest: ModuleManifest, moduleDir: string): Promise<MigrationFile[]> {
    const applied = await this.applied(manifest.id)
    const files = MigrationRunner.filesOf(moduleDir)
    for (const file of files) {
      const checksum = applied.get(file.name)
      if (checksum && checksum !== file.checksum) {
        throw new ValidationError(
          __('{id}: uygulanmış migration değiştirilmiş ({name}). Düzeltme yeni bir ileri migration ile yapılır.', { id: manifest.id, name: file.name })
        )
      }
    }
    return files.filter((f) => !applied.has(f.name))
  }

  async run(manifest: ModuleManifest, moduleDir: string): Promise<string[]> {
    const files = MigrationRunner.filesOf(moduleDir)
    if (files.length > 0 && !manifest.capabilities.includes('migrations')) {
      throw new ValidationError(__('{id}: migration dosyaları var ama "migrations" kabiliyeti bildirilmemiş.', { id: manifest.id }))
    }
    const ownership = MigrationRunner.ownershipIssues(manifest, files)
    if (ownership.length > 0) {
      throw new ValidationError(__('{id}: migration sahiplik ihlali', { id: manifest.id }), ownership)
    }
    const portability = MigrationRunner.portabilityIssues(files)
    if (portability.length > 0) {
      throw new ValidationError(__('{id}: migration taşınabilirlik ihlali (PDF 7.3)', { id: manifest.id }), portability)
    }
    const applied: string[] = []
    for (const file of await this.pending(manifest, moduleDir)) {
      await this.#tx.transaction(async (uow) => {
        if (file.kind === 'sql') {
          for (const statement of splitStatements(file.sql)) await uow.connection.run(statement)
        } else {
          await this.#runBuilder(manifest, file, uow)
        }
        await uow.connection.run('INSERT INTO core_migrations (module_id, name, checksum, applied_at) VALUES (?, ?, ?, ?)', [
          manifest.id,
          file.name,
          file.checksum,
          this.#context.now().toISOString(),
        ])
      })
      applied.push(file.name)
    }
    await this.assertSchema(manifest)
    return applied
  }

  /**
   * Knex schema builder migration'ı (PDF 5.5, 7.3). Modüle yalnızca tablo
   * işlemleri açılır (ham SQL yok); her tablo adı modül önekiyle denetlenir,
   * üretilen SQL taşınabilirlik kurallarından geçmeden çalıştırılmaz.
   */
  async #runBuilder(manifest: ModuleManifest, file: MigrationFile, uow: UnitOfWork): Promise<void> {
    const loaded = (await import(pathToFileURL(file.path).href)) as { default?: unknown }
    const definition = loaded.default
    if (!isMigrationDefinition(definition)) {
      throw new ValidationError(__('{id}: {name} varsayılan export olarak defineMigration() döndürmeli.', { id: manifest.id, name: file.name }))
    }
    const builder = uow.connection.client.schema
    const prefix = manifest.data.tablePrefix
    const assertOwned = (table: unknown) => {
      if (typeof table !== 'string' || !table.toLowerCase().startsWith(prefix)) {
        throw new ValidationError(__('{id}: migration sahiplik ihlali', { id: manifest.id }), [
          { path: `migrations/${file.name}`, message: __('başka modülün tablosuna dokunuyor: {table}', { table: String(table) }) },
        ])
      }
    }
    const schema = Object.fromEntries(
      SCHEMA_METHODS.map((method) => [
        method,
        (table: string, ...rest: unknown[]) => {
          assertOwned(table)
          if (method === 'renameTable') assertOwned(rest[0])
          const result = (builder as unknown as Record<string, (...args: unknown[]) => unknown>)[method]!(table, ...rest)
          return method === 'hasTable' || method === 'hasColumn' ? result : schema
        },
      ])
    ) as unknown as MigrationSchema
    await definition.up(schema)
    const statements = (builder.toSQL() as Array<{ sql: string }>).map((s) => s.sql).filter((sql) => typeof sql === 'string')
    // PRAGMA'yı Knex'in SQLite tablo yeniden oluşturma yardımcısı kendisi üretir; modül yazamaz
    const issues = checkPortability(statements.join(';\n')).filter((i) => i.rule !== 'no-pragma')
    if (issues.length > 0) {
      throw new ValidationError(
        __('{id}: migration taşınabilirlik ihlali (PDF 7.3)', { id: manifest.id }),
        issues.map((i) => ({ path: `migrations/${file.name}`, message: `${i.rule}: ${i.message} (${i.excerpt})` }))
      )
    }
    await builder
  }

  /**
   * Bildirilen tablolar var mı; company kapsamlı tablolarda company_id NOT NULL
   * ve company_id ile başlayan bir indeks var mı (PDF 5.7, 7.6 şema kuralı).
   */
  async assertSchema(manifest: ModuleManifest): Promise<void> {
    const connection = this.#tx.connectionForRead()
    const issues: ValidationIssue[] = []
    for (const table of manifest.data.tables) {
      const columns = await connection.all<{ name: string; notnull: number }>(`PRAGMA table_info("${table.name}")`)
      if (columns.length === 0) {
        issues.push({ path: `data.tables.${table.name}`, message: __('tablo migration’larla oluşturulmamış') })
        continue
      }
      if (table.scope === 'company') {
        const companyColumn = columns.find((c) => c.name === 'company_id')
        if (!companyColumn || companyColumn.notnull !== 1) {
          issues.push({ path: `data.tables.${table.name}`, message: __('company_id NOT NULL kolonu zorunlu') })
        }
        const indexes = await connection.all<{ name: string }>(`PRAGMA index_list("${table.name}")`)
        let hasCompanyIndex = false
        for (const index of indexes) {
          const first = await connection.get<{ name: string }>(`PRAGMA index_info("${index.name}")`)
          if (first?.name === 'company_id') hasCompanyIndex = true
        }
        if (!hasCompanyIndex) issues.push({ path: `data.tables.${table.name}`, message: __('company_id ile başlayan indeks zorunlu') })
      }
    }
    if (issues.length > 0) throw new ValidationError(__('{id}: şema kuralları ihlal edildi', { id: manifest.id }), issues)
  }
}

