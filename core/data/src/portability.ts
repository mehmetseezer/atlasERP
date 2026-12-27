/**
 * Taşınabilirlik taraması (PDF 7.3, 10.4): Faz A'dan itibaren migration'larda
 * PostgreSQL'e taşınamayacak SQLite'a özgü yapılar reddedilir. `atlas
 * db:check-portability` (Aşama 7) aynı kuralları kullanır.
 */
import { translated } from '@atlas/kernel'
export interface PortabilityIssue {
  readonly rule: string
  readonly message: string
  readonly line: number
  readonly excerpt: string
}

interface Rule {
  readonly id: string
  readonly pattern: RegExp
  readonly message: string
}

const RULES: readonly Rule[] = translated([
  {
    id: 'no-autoincrement',
    pattern: /\bAUTOINCREMENT\b/i,
    message: 'AUTOINCREMENT yasak; kimlik ULID (TEXT) olarak uygulamada üretilir.',
  },
  {
    id: 'no-float',
    pattern: /\b(?:REAL|FLOAT|DOUBLE(?:\s+PRECISION)?|DECIMAL|NUMERIC)\b/i,
    message: 'Ondalık/float kolon yasak; para INTEGER küçük birim, miktar ölçekli INTEGER (Money/Quantity).',
  },
  {
    id: 'no-json1',
    pattern: /\bjson(?:_\w+)?\s*\(|->>?/i,
    message: 'JSON1 işlevleri yasak; JSON TEXT olarak saklanır, sorgulanacak alan ayrı kolona alınır.',
  },
  { id: 'no-glob', pattern: /\bGLOB\b/i, message: 'GLOB SQLite’a özgü; LIKE veya arama portu kullanın.' },
  {
    id: 'no-insert-or',
    pattern: /\b(?:INSERT\s+OR\s+\w+|REPLACE\s+INTO)\b/i,
    message: 'INSERT OR … / REPLACE INTO SQLite’a özgü; ON CONFLICT … DO … kullanın.',
  },
  { id: 'no-without-rowid', pattern: /\bWITHOUT\s+ROWID\b/i, message: 'WITHOUT ROWID SQLite’a özgü.' },
  { id: 'no-pragma', pattern: /\bPRAGMA\b/i, message: 'PRAGMA migration içinde kullanılamaz (DB Manager yönetir).' },
  {
    id: 'no-sqlite-datetime',
    pattern: /\b(?:datetime|strftime|julianday|unixepoch)\s*\(/i,
    message: 'SQLite tarih işlevleri yasak; tarih uygulamada ISO-8601 UTC TEXT olarak üretilir.',
  },
  { id: 'no-attach', pattern: /\b(?:ATTACH|DETACH)\s+DATABASE\b/i, message: 'ATTACH DATABASE yasak (tek dosya, tek sahip).' },
])

/** Yorumları ve metin sabitlerini satır yapısını koruyarak boşaltır. */
function stripCommentsAndStrings(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/--[^\n]*/g, (m) => ' '.repeat(m.length))
    .replace(/'(?:[^']|'')*'/g, (m) => m.replace(/[^\n]/g, ' '))
}

export function checkPortability(sql: string): PortabilityIssue[] {
  const cleaned = stripCommentsAndStrings(sql).split('\n')
  const original = sql.split('\n')
  const issues: PortabilityIssue[] = []
  cleaned.forEach((line, index) => {
    for (const rule of RULES) {
      if (rule.pattern.test(line)) {
        issues.push({ rule: rule.id, message: rule.message, line: index + 1, excerpt: original[index]!.trim().slice(0, 120) })
      }
    }
  })
  return issues
}
