import type { SqlConnection } from './connection.ts'

/**
 * Core'un sahip olduğu platform tabloları (PDF 7.5: core_*). Taşınabilirlik
 * kuralları: ULID TEXT kimlik, ISO-8601 TEXT tarih, AUTOINCREMENT yok,
 * JSON TEXT olarak (PDF 7.3).
 */
const CORE_SCHEMA_STEPS: ReadonlyArray<{ id: string; sql: string }> = [
  {
    id: '0001_core_modules',
    sql: `
      CREATE TABLE IF NOT EXISTS core_modules (
        id TEXT PRIMARY KEY NOT NULL,
        version TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('INSTALLED','ENABLED','DISABLED','UNINSTALLED')),
        installed_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`,
  },
  {
    id: '0002_core_migrations',
    sql: `
      CREATE TABLE IF NOT EXISTS core_migrations (
        module_id TEXT NOT NULL,
        name TEXT NOT NULL,
        checksum TEXT NOT NULL,
        applied_at TEXT NOT NULL,
        PRIMARY KEY (module_id, name)
      );`,
  },
  {
    id: '0003_core_outbox',
    sql: `
      CREATE TABLE IF NOT EXISTS core_outbox (
        id TEXT PRIMARY KEY NOT NULL,
        event_name TEXT NOT NULL,
        payload TEXT NOT NULL,
        company_id TEXT,
        actor_id TEXT,
        correlation_id TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS core_outbox_status_idx ON core_outbox (status, occurred_at);`,
  },
  {
    // PDF 8.5: sunucu tarafı oturum kaydı; oturum kimliği yalnızca SHA-256 özetiyle saklanır.
    id: '0004_core_sessions',
    sql: `
      CREATE TABLE IF NOT EXISTS core_sessions (
        id_hash TEXT PRIMARY KEY NOT NULL,
        data TEXT NOT NULL,
        user_id TEXT,
        created_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        idle_expires_at TEXT NOT NULL,
        absolute_expires_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS core_sessions_user_idx ON core_sessions (user_id);
      CREATE INDEX IF NOT EXISTS core_sessions_expiry_idx ON core_sessions (idle_expires_at);`,
  },
]

export const CORE_TABLES = ['core_modules', 'core_migrations', 'core_outbox', 'core_sessions', 'core_schema'] as const

/** Core şemasını idempotent olarak kurar. Yazma kilidi altında çağrılmalıdır. */
export function ensureCoreSchema(connection: SqlConnection, now: () => Date): string[] {
  connection.exec(`CREATE TABLE IF NOT EXISTS core_schema (id TEXT PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL);`)
  const applied = new Set(connection.all<{ id: string }>('SELECT id FROM core_schema').map((r) => r.id))
  const newlyApplied: string[] = []
  for (const step of CORE_SCHEMA_STEPS) {
    if (applied.has(step.id)) continue
    connection.exec('BEGIN IMMEDIATE')
    try {
      connection.exec(step.sql)
      connection.run('INSERT INTO core_schema (id, applied_at) VALUES (?, ?)', [step.id, now().toISOString()])
      connection.exec('COMMIT')
      newlyApplied.push(step.id)
    } catch (error) {
      connection.exec('ROLLBACK')
      throw error
    }
  }
  return newlyApplied
}
