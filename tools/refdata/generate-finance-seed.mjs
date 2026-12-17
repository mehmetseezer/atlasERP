#!/usr/bin/env node
/**
 * Base modülünün finansal ana veri tohumunu üretir:
 *   addons/base/infrastructure/migrations/0007_seed_financial_data.sql
 *
 * Kaynaklar (ayrıntı ve lisanslar: tools/refdata/README.md):
 *   - Para birimleri: currency-codes (MIT), ISO 4217 kodları ve küçük birim basamakları;
 *     Türkçe ad ve sembol Node'un ICU (CLDR) verisinden
 *   - GİB vergi türü kodları: tools/refdata/sources/gib-vergi-turu-kodlari.txt
 *   - Teslim koşulları: Incoterms 2020 kodları ve Türkçe karşılıkları (bu dosyada)
 *
 * Kullanım (paket npm pack ile ayrı bir klasöre açılır; yalnızca veri dosyası okunur):
 *   node tools/refdata/generate-finance-seed.mjs <currency-codes/package> tools/refdata/sources/gib-vergi-turu-kodlari.txt
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const [currencyDir, taxCodeFile] = process.argv.slice(2)
if (!currencyDir || !taxCodeFile) {
  console.error('kullanım: generate-finance-seed.mjs <currency-codes/package> <gib-vergi-turu-kodlari.txt>')
  process.exit(1)
}

const q = (value) => `'${String(value).replace(/'/g, "''")}'`
const SEEDED_AT = '2026-12-17T00:00:00.000Z'
const BATCH = 100
const out = ['-- Üretici: tools/refdata/generate-finance-seed.mjs. Elle değiştirmeyin.', '']

function insert(table, columns, rows) {
  for (let i = 0; i < rows.length; i += BATCH) {
    out.push(`INSERT INTO ${table} (${columns.join(', ')}) VALUES`)
    out.push(
      rows
        .slice(i, i + BATCH)
        .map((r) => `  (${r.join(', ')})`)
        .join(',\n') + ';'
    )
  }
  out.push('')
}

// --- Para birimleri -----------------------------------------------------------------------
// data.js bir CommonJS dizisidir; çalıştırmak yerine JSON kısmı ayıklanır.
const source = readFileSync(join(currencyDir, 'data.js'), 'utf8')
const currencies = JSON.parse(source.slice(source.indexOf('['), source.lastIndexOf(']') + 1))
// Fon, kıymetli maden ve test kodları para birimi olarak kullanılmaz. XDR (SDR) TCMB'de yayımlandığı için kalır.
const EXCLUDED = new Set(['XAG', 'XAU', 'XBA', 'XBB', 'XBC', 'XBD', 'XPD', 'XPT', 'XSU', 'XTS', 'XUA', 'XXX'])
// TCMB'nin günlük kur listesindeki para birimleri ve TRY varsayılan olarak etkindir.
const ACTIVE = new Set(
  'TRY USD EUR GBP CHF JPY AUD CAD DKK SEK NOK SAR KWD RON RUB CNY PKR QAR KRW AZN AED KZT XDR'.split(' ')
)
const names = new Intl.DisplayNames('tr', { type: 'currency' })
const symbolOf = (code) => {
  try {
    const part = new Intl.NumberFormat('tr', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' })
      .formatToParts(1)
      .find((p) => p.type === 'currency')
    return part && part.value !== code ? part.value : ''
  } catch {
    return ''
  }
}
const titleCase = (s) => s.charAt(0).toLocaleUpperCase('tr') + s.slice(1)
const currencyRows = currencies
  .filter((c) => !EXCLUDED.has(c.code))
  .map((c) => {
    // XDR'nin ISO'da küçük birimi yoktur; tutarlar 2 basamakla gösterilir.
    const minor = c.code === 'XDR' ? 2 : c.digits
    const name = titleCase(names.of(c.code) ?? c.currency)
    return [
      q(c.code),
      q(c.number),
      q(name),
      q(symbolOf(c.code)),
      String(minor),
      ACTIVE.has(c.code) ? '1' : '0',
      '1',
      q(SEEDED_AT),
      q(SEEDED_AT),
    ]
  })
insert(
  'base_currencies',
  ['code', 'numeric_code', 'name', 'symbol', 'minor_units', 'is_active', 'version', 'created_at', 'updated_at'],
  currencyRows
)

// --- GİB vergi türü kodları ---------------------------------------------------------------
const taxCodes = []
for (const line of readFileSync(taxCodeFile, 'utf8').split('\n')) {
  const m = /^\s*(\d{4})\s+(\S.*?)\s*$/.exec(line)
  if (m) taxCodes.push([q(m[1]), q(m[2])])
}
if (taxCodes.length !== 711) throw new Error(`beklenen 711 vergi kodu, bulunan ${taxCodes.length}`)
insert('base_tax_codes', ['code', 'name'], taxCodes)

// --- Teslim koşulları (Incoterms 2020) ----------------------------------------------------
const INCOTERMS = [
  ['EXW', 'İşyerinde teslim', 'any'],
  ['FCA', 'Taşıyıcıya masrafsız teslim', 'any'],
  ['CPT', 'Taşıma ücreti ödenmiş olarak teslim', 'any'],
  ['CIP', 'Taşıma ve sigorta ücreti ödenmiş olarak teslim', 'any'],
  ['DAP', 'Belirlenen yerde teslim', 'any'],
  ['DPU', 'Belirlenen yerde boşaltılmış olarak teslim', 'any'],
  ['DDP', 'Gümrük vergileri ödenmiş olarak teslim', 'any'],
  ['FAS', 'Gemi doğrultusunda masrafsız teslim', 'sea'],
  ['FOB', 'Gemide masrafsız teslim', 'sea'],
  ['CFR', 'Masraflar ve navlun ödenmiş olarak teslim', 'sea'],
  ['CIF', 'Masraflar, sigorta ve navlun ödenmiş olarak teslim', 'sea'],
]
insert(
  'base_incoterms',
  ['code', 'name', 'transport', 'sequence', 'is_active'],
  INCOTERMS.map(([code, name, transport], i) => [q(code), q(name), q(transport), String(i + 1), '1'])
)

process.stdout.write(out.join('\n'))
process.stderr.write(
  `${currencyRows.length} para birimi, ${taxCodes.length} vergi kodu, ${INCOTERMS.length} teslim koşulu\n`
)
