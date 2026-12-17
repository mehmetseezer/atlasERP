/**
 * GİB "Defterdarlık ve Vergi Daireleri Listesi" (pdftotext -layout çıktısı) üzerinden
 * base_tax_offices hazır verisini üretir. Yalnızca muhasebe birimi kodu olan satırlar alınır;
 * kodu olmayan şubeler bağlı oldukları vergi dairesi üzerinden işlem görür. Kullanım:
 *   node tools/refdata/generate-tax-office-seed.mjs tools/refdata/sources/gib-defterdarlik-ve-vergi-daireleri-2026-06-18.txt
 */
import { readFileSync } from 'node:fs'

const SEEDED_AT = '2026-12-17T00:00:00.000Z'
const EXPECTED = 860 // Listenin başlığındaki toplam (859 vergi dairesi müdürlüğü + 1 defterdarlık)
const text = readFileSync(process.argv[2], 'utf8')
const rows = []
for (const line of text.split('\n')) {
  const m = /^\s*(\d{2}) +(\S.*?)\s{2,}.*?\s(\d{5})\s+(\S.*?)\s*$/.exec(line)
  if (!m) continue
  const [, plate, , code, raw] = m
  if (code.slice(0, 2) !== plate) throw new Error(`kod ile plaka uyuşmuyor: ${line}`)
  const name = raw
    .replace(/\s*\(\*+\)\s*$/, '')
    .replace(/ Müdürlüğü$/, '')
    .trim()
  rows.push({ code, name, cityCode: `TR-${plate}` })
}
if (rows.length !== EXPECTED) throw new Error(`beklenen ${EXPECTED} kayıt, bulunan ${rows.length}`)
if (new Set(rows.map((r) => r.code)).size !== rows.length) throw new Error('aynı kod iki kez geçiyor')
rows.sort((a, b) => a.code.localeCompare(b.code))
const q = (s) => `'${s.replaceAll("'", "''")}'`
const out = [
  '-- Kaynak: GİB Defterdarlık ve Vergi Daireleri Listesi (2026-06-18). Üretici: tools/refdata/generate-tax-office-seed.mjs',
]
for (let i = 0; i < rows.length; i += 100) {
  out.push(
    'INSERT INTO base_tax_offices (id, code, name, city_code, is_active, version, created_at, updated_at) VALUES',
    rows
      .slice(i, i + 100)
      .map(
        (r) =>
          `  (${q('TR-VD-' + r.code)}, ${q(r.code)}, ${q(r.name)}, ${q(r.cityCode)}, 1, 1, ${q(SEEDED_AT)}, ${q(SEEDED_AT)})`
      )
      .join(',\n') + ';'
  )
}
process.stdout.write(out.join('\n') + '\n')
process.stderr.write(`${rows.length} vergi dairesi\n`)
