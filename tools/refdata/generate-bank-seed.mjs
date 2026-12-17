/**
 * TCMB "Ödeme Sistemleri Katılımcıları" listesinden (pdftotext -layout çıktısı) base_banks
 * hazır verisini üretir. Kullanım:
 *   node tools/refdata/generate-bank-seed.mjs tools/refdata/sources/tcmb-odeme-sistemleri-katilimcilari-2026.txt
 */
import { readFileSync } from 'node:fs'

const SEEDED_AT = '2026-12-17T00:00:00.000Z'
const text = readFileSync(process.argv[2], 'utf8')
const rows = []
for (const line of text.split('\n')) {
  const m = /^\s*\d+\s+(\d{4})\s+(.+?)\s*$/.exec(line)
  if (!m) continue
  const name = m[2].replace(/\s*\(\*+\)\s*$/, '').trim()
  rows.push({ code: m[1], name })
}
if (rows.length < 50) throw new Error(`beklenenden az satır: ${rows.length}`)
const codes = new Set(rows.map((r) => r.code))
if (codes.size !== rows.length) throw new Error('aynı EFT kodu iki kez geçiyor')
rows.sort((a, b) => a.code.localeCompare(b.code))
const q = (s) => `'${s.replaceAll("'", "''")}'`
const out = [
  '-- Kaynak: TCMB Ödeme Sistemleri Katılımcıları (2026). Üretici: tools/refdata/generate-bank-seed.mjs',
  'INSERT INTO base_banks (id, eft_code, name, swift, is_active, version, created_at, updated_at) VALUES',
  rows
    .map((r) => `  (${q('TR-BANK-' + r.code)}, ${q(r.code)}, ${q(r.name)}, '', 1, 1, ${q(SEEDED_AT)}, ${q(SEEDED_AT)})`)
    .join(',\n') + ';',
]
process.stdout.write(out.join('\n') + '\n')
process.stderr.write(`${rows.length} banka\n`)
