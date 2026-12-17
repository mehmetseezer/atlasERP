#!/usr/bin/env node
/**
 * Base modülünün genel ana veri tohumunu (seed) üretir:
 *   addons/base/infrastructure/migrations/0003_seed_master_data.sql
 *
 * Kaynaklar (ayrıntı ve lisanslar: tools/refdata/README.md):
 *   - Ülkeler: i18n-iso-countries (MIT), ISO 3166-1 kodları ve Türkçe adlar
 *   - İller ve ilçeler: turkey-neighbourhoods (MIT), 81 il (plaka kodu) ve ilçeler
 *   - Ölçü birimleri: UN/ECE Recommendation 20 kodlarından e-Fatura'da kullanılan seçki (bu dosyada)
 *
 * Kullanım (paketler npm pack ile ayrı bir klasöre açılır; kodları çalıştırılmaz, yalnızca JSON okunur):
 *   node tools/refdata/generate-base-seed.mjs <i18n-iso-countries/package> <turkey-neighbourhoods/package> > 0003_seed_master_data.sql
 *
 * Uygulanmış migration değiştirilemez: veri güncellemesi yeni bir migration dosyasıyla yapılır.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const [countriesDir, neighbourhoodsDir] = process.argv.slice(2)
if (!countriesDir || !neighbourhoodsDir) {
  console.error('kullanım: generate-base-seed.mjs <i18n-iso-countries> <turkey-neighbourhoods>')
  process.exit(1)
}

const readJson = (...parts) => JSON.parse(readFileSync(join(...parts), 'utf8'))
const q = (value) => `'${String(value).replace(/'/g, "''")}'`
const collator = new Intl.Collator('tr')
const SEEDED_AT = '2026-12-17T00:00:00.000Z'
const BATCH = 100

function insert(table, columns, rows) {
  const out = []
  for (let i = 0; i < rows.length; i += BATCH) {
    const values = rows.slice(i, i + BATCH).map((r) => `  (${r.map(q).join(', ')})`)
    out.push(`INSERT INTO ${table} (${columns.join(', ')}) VALUES\n${values.join(',\n')};`)
  }
  return out.join('\n')
}

// --- Ülkeler -------------------------------------------------------------------------------
const codes = readJson(countriesDir, 'codes.json') // [alpha2, alpha3, numeric, ...]
const trNames = readJson(countriesDir, 'langs', 'tr.json').countries
const NAME_OVERRIDES = { US: 'Amerika Birleşik Devletleri' } // kaynakta kısaltmalı ad listesi var
const countries = codes
  .map(([alpha2, alpha3, numeric]) => {
    const raw = NAME_OVERRIDES[alpha2] ?? trNames[alpha2]
    const name = Array.isArray(raw) ? raw[0] : raw
    if (!name) throw new Error(`Türkçe ad yok: ${alpha2}`)
    return [alpha2, alpha3, numeric, name, 1]
  })
  .sort((a, b) => collator.compare(a[3], b[3]))

// --- İller ve ilçeler ----------------------------------------------------------------------
const data = join(neighbourhoodsDir, 'src', 'data')
const cityList = readJson(data, 'cityList.json') // [{ code: '01', name: 'Adana' }]
const districtsByCity = readJson(data, 'districtsByCityCode.json') // { '01': ['Aladağ', ...] }
if (cityList.length !== 81) throw new Error(`81 il bekleniyordu, ${cityList.length} geldi`)
const cities = cityList.map((c) => [`TR-${c.code}`, 'TR', c.code, c.name, 1])
const districts = cityList.flatMap((c) =>
  [...districtsByCity[c.code]]
    .sort(collator.compare)
    .map((name, i) => [`TR-${c.code}-${String(i + 1).padStart(3, '0')}`, `TR-${c.code}`, name, 1])
)

// --- Ölçü birimleri ------------------------------------------------------------------------
// Kategori: kod, ad, sıra, dönüştürülebilir mi. Ambalaj ve dönem birimleri ürüne/takvime göre
// değiştiği için kendi aralarında genel çevrime kapalıdır (çevrim product modülünde tanımlanır).
const categories = [
  ['unit', 'Adet', 10, 1],
  ['weight', 'Ağırlık', 20, 1],
  ['volume', 'Hacim', 30, 1],
  ['length', 'Uzunluk', 40, 1],
  ['area', 'Alan', 50, 1],
  ['time', 'Zaman', 60, 1],
  ['energy', 'Enerji', 70, 1],
  ['packaging', 'Ambalaj', 80, 0],
  ['period', 'Dönem', 90, 0],
]
// Birim: UN/ECE Rec 20 kodu, kategori, ad, simge, 1 birim = pay/payda referans birim, referans mı, ondalık basamak
const uoms = [
  ['C62', 'unit', 'Adet', 'adet', 1, 1, 1, 0],
  ['PR', 'unit', 'Çift', 'çift', 2, 1, 0, 0],
  ['DZN', 'unit', 'Düzine', 'düzine', 12, 1, 0, 0],
  ['KGM', 'weight', 'Kilogram', 'kg', 1, 1, 1, 3],
  ['GRM', 'weight', 'Gram', 'g', 1, 1000, 0, 2],
  ['MGM', 'weight', 'Miligram', 'mg', 1, 1000000, 0, 0],
  ['TNE', 'weight', 'Ton', 't', 1000, 1, 0, 3],
  ['LTR', 'volume', 'Litre', 'L', 1, 1, 1, 3],
  ['MLT', 'volume', 'Mililitre', 'mL', 1, 1000, 0, 0],
  ['MTQ', 'volume', 'Metreküp', 'm³', 1000, 1, 0, 3],
  ['MTR', 'length', 'Metre', 'm', 1, 1, 1, 3],
  ['MMT', 'length', 'Milimetre', 'mm', 1, 1000, 0, 0],
  ['CMT', 'length', 'Santimetre', 'cm', 1, 100, 0, 1],
  ['KMT', 'length', 'Kilometre', 'km', 1000, 1, 0, 3],
  ['MTK', 'area', 'Metrekare', 'm²', 1, 1, 1, 2],
  ['CMK', 'area', 'Santimetrekare', 'cm²', 1, 10000, 0, 0],
  ['DAA', 'area', 'Dekar', 'da', 1000, 1, 0, 3],
  ['HAR', 'area', 'Hektar', 'ha', 10000, 1, 0, 3],
  ['HUR', 'time', 'Saat', 'sa', 1, 1, 1, 2],
  ['SEC', 'time', 'Saniye', 'sn', 1, 3600, 0, 0],
  ['MIN', 'time', 'Dakika', 'dk', 1, 60, 0, 0],
  ['DAY', 'time', 'Gün', 'gün', 24, 1, 0, 2],
  ['WEE', 'time', 'Hafta', 'hafta', 168, 1, 0, 2],
  ['KWH', 'energy', 'Kilovatsaat', 'kWh', 1, 1, 1, 3],
  ['WHR', 'energy', 'Vatsaat', 'Wh', 1, 1000, 0, 0],
  ['MWH', 'energy', 'Megavatsaat', 'MWh', 1000, 1, 0, 3],
  ['SET', 'packaging', 'Set', 'set', 1, 1, 0, 0],
  ['BX', 'packaging', 'Kutu', 'kutu', 1, 1, 0, 0],
  ['PA', 'packaging', 'Paket', 'paket', 1, 1, 0, 0],
  ['CT', 'packaging', 'Koli', 'koli', 1, 1, 0, 0],
  ['MON', 'period', 'Ay', 'ay', 1, 1, 0, 0],
  ['ANN', 'period', 'Yıl', 'yıl', 1, 1, 0, 0],
]

const sql = [
  '-- Bu dosya tools/refdata/generate-base-seed.mjs ile üretildi; elle düzenlemeyin.',
  '-- Kaynaklar ve lisanslar: tools/refdata/README.md',
  `-- ${countries.length} ülke, ${cities.length} il, ${districts.length} ilçe, ${categories.length} birim kategorisi, ${uoms.length} ölçü birimi.`,
  '',
  insert('base_countries', ['code', 'alpha3', 'numeric_code', 'name', 'is_active'], countries),
  '',
  insert('base_cities', ['code', 'country_code', 'plate_code', 'name', 'is_active'], cities),
  '',
  insert('base_districts', ['id', 'city_code', 'name', 'is_active'], districts),
  '',
  insert('base_uom_categories', ['code', 'name', 'sequence', 'is_convertible'], categories),
  '',
  insert(
    'base_uoms',
    [
      'code',
      'category_code',
      'name',
      'symbol',
      'factor_numerator',
      'factor_denominator',
      'is_reference',
      'rounding',
      'is_active',
      'version',
      'created_at',
      'updated_at',
    ],
    uoms.map((u) => [...u, 1, 1, SEEDED_AT, SEEDED_AT])
  ),
  '',
].join('\n')

process.stdout.write(sql)
