#!/usr/bin/env node
/**
 * GİB UBL-TR Kod Listeleri'nden (sürüm 1.43, Temmuz 2026) KDV istisna, özel matrah,
 * ihraç kayıtlı satış ve tevkifat kodlarını okuyup tohum dosyasını üretir:
 *   addons/base/infrastructure/migrations/0009_seed_tax_exemptions_and_withholding.sql
 *
 * Girdi, kılavuz PDF'inin `pdftotext -layout` çıktısından ilgili bölümün kesitidir
 * (tools/refdata/sources/ubltr-kod-listeleri-1.43.txt).
 *
 * PDF tablosunda uzun adlar birkaç satıra kırılır ve kod, satır grubunun dikey ortasında
 * durur. Bu yüzden her kayıt koda göre simetriktir: kod satırından önce k satır, sonra
 * k satır ad parçası gelir. Sayfa sonunda bölünen kayıtlarda (kod satırında metin varken
 * yeni sayfanın başına taşan satırlar) taşan satır önceki koda eklenir. Sonuçta beklenen
 * kod sayıları ve kod aralıkları doğrulanır; uymayan bir liste üretimi durdurur.
 *
 * Kullanım:
 *   node tools/refdata/generate-tax-code-lists-seed.mjs tools/refdata/sources/ubltr-kod-listeleri-1.43.txt
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const [sourceFile] = process.argv.slice(2)
if (!sourceFile) {
  console.error('kullanım: generate-tax-code-lists-seed.mjs <ubltr-kod-listeleri-1.43.txt>')
  process.exit(1)
}

const SECTIONS = [
  { header: 'KISMİ İSTİSNA KODLARI LİSTESİ', type: 'vat_partial', kind: 'exemption' },
  { header: 'TAM İSTİSNA KODLARI LİSTESİ', type: 'vat_full', kind: 'exemption' },
  { header: 'DİĞER İŞLEM TÜRÜ KODLARI LİSTESİ', type: 'vat_other', kind: 'exemption' },
  { header: 'ÖTV İSTİSNA KODLARI LİSTESİ', type: 'excise', kind: 'exemption' },
  { header: 'KONAKLAMA VERGİSİ İSTİSNA KODLARI LİSTESİ', type: 'accommodation', kind: 'exemption' },
  { header: 'ÖZEL MATRAH KODLARI LİSTESİ', type: 'special_base', kind: 'exemption' },
  { header: 'İHRAÇ KAYITLI SATIŞLAR', type: 'export_registered', kind: 'exemption' },
  { header: 'TEVKİFAT KODLARI LİSTESİ', type: 'withholding', kind: 'withholding' },
]
const END_MARKERS = ['1.9 TaxTypeCode', '1.10 ']

const lines = readFileSync(sourceFile, 'utf8').split('\n')

/** Bölüm başlığından sonraki tablo satırlarını, sayfa altlıklarını ayıklayarak döndürür. */
function sectionLines(index) {
  const start = lines.findIndex((l) => l.includes(SECTIONS[index].header))
  if (start < 0) throw new Error(`bölüm bulunamadı: ${SECTIONS[index].header}`)
  const rows = []
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]
    if (SECTIONS.some((s) => line.includes(s.header))) break
    if (END_MARKERS.some((m) => line.startsWith(m))) break
    if (/^\s*\*/.test(line) || (/^\S/.test(line.slice(0, 4)) && !/^UBL-TR|^Versiyon:/.test(line))) {
      continue // dipnot ve tablo dışındaki açıklama paragrafları (sola dayalı)
    }
    if (/^UBL-TR Kod Listeleri\s/.test(line) || /^Versiyon:/.test(line)) {
      rows.push({ pageBreak: true })
      continue
    }
    if (/^\s*\d+\s*$/.test(line) && !/^\s*\d{3}\s*$/.test(line)) continue // dipnot numarası
    if (/^\s*https?:\/\//.test(line)) continue
    if (/^\s*(KODU|KODLARI LİSTESİ)\b/.test(line) && /ADI/.test(line + lines[i + 1])) continue
    if (/^\s*KODLARI LİSTESİ\s*$/.test(line)) continue
    if (!line.trim()) continue
    const code = line.match(/^\s{0,8}(\d{3})\**(?:\s+(.*?))?\s*$/)
    if (code) {
      let text = code[2] ?? ''
      let rate
      const r = text.match(/^(.*?)\s{3,}(\d+)\/(\d+)$/) ?? text.match(/^()(\d+)\/(\d+)$/)
      if (r) {
        text = r[1]
        rate = [Number(r[2]), Number(r[3])]
      }
      rows.push({ code: code[1], text: text.trim(), rate })
    } else {
      rows.push({ text: line.trim() })
    }
  }
  return rows
}

/** Satırları simetri kuralıyla kayıtlara böler. */
function parse(rows) {
  const records = []
  let pending = [] // henüz bir koda bağlanmamış ad satırları (sonraki kodun "önce" kısmı)
  let need = 0 // son kodun hâlâ beklediği "sonra" satırı
  let afterBreak = false
  let pendingAfterBreak = false
  for (const row of rows) {
    if (row.pageBreak) {
      afterBreak = true
      continue
    }
    if (row.code === undefined) {
      const last = records.at(-1)
      if (last && need > 0) {
        last.parts.push(row.text)
        need--
      } else {
        if (pending.length === 0) pendingAfterBreak = afterBreak
        pending.push(row.text)
      }
      continue
    }
    if (need > 0) {
      // Son kodun "önce" satırları aslında bir önceki kaydın devamıymış (kod satırında
      // metni olan ve alta taşan kayıt). Onları geri taşı; ancak bu durumda simetri tutar.
      const last = records.at(-1)
      const prev = records.at(-2)
      if (!last.text || !prev?.splitCandidate || last.before !== need) {
        throw new Error(`${last.code}: ${need} satır eksik kaldı`)
      }
      prev.parts.push(...last.parts.splice(0, last.before))
      prev.splitCandidate = false
    }
    const prev = records.at(-1)
    if (row.text && pending.length && pendingAfterBreak && prev?.splitCandidate) {
      prev.parts.push(...pending) // sayfa sonunda bölünen kayıt: taşan satırlar önceki koda ait
      pending = []
    }
    const before = pending
    pending = []
    pendingAfterBreak = false
    const parts = [...before, ...(row.text ? [row.text] : [])]
    if (!row.text && before.length === 0) throw new Error(`${row.code}: adsız kod`)
    records.push({
      code: row.code,
      parts,
      rate: row.rate,
      text: Boolean(row.text),
      before: before.length,
      splitCandidate: Boolean(row.text) && before.length === 0,
    })
    need = before.length
    afterBreak = false
  }
  if (need > 0 || pending.length) throw new Error(`bölüm sonunda artan satır: ${pending.join(' | ')}`)
  return records.map((r) => ({
    code: r.code,
    name: r.parts
      .join(' ')
      .replace(/\s+/g, ' ')
      .replace(/\[\s*/g, '[')
      .replace(/\s+\]/g, ']')
      .replace(/-\s+\(/g, '-(')
      .replace(/\(I\/C-\s+/g, '(I/C-')
      .trim(),
    rate: r.rate,
  }))
}

const EXPECTED = {
  vat_partial: { count: 39, first: '201', last: '250' },
  vat_full: { count: 46, first: '301', last: '351' },
  vat_other: { count: 1, first: '555', last: '555' },
  excise: { count: 9, first: '101', last: '151' },
  accommodation: { count: 1, first: '001', last: '001' },
  special_base: { count: 12, first: '801', last: '812' },
  export_registered: { count: 4, first: '701', last: '704' },
  withholding: { count: 52, first: '601', last: '825' },
}

const exemptions = []
const withholding = []
SECTIONS.forEach((section, i) => {
  const records = parse(sectionLines(i))
  const exp = EXPECTED[section.type]
  const got = { count: records.length, first: records[0]?.code, last: records.at(-1)?.code }
  if (got.count !== exp.count || got.first !== exp.first || got.last !== exp.last) {
    throw new Error(`${section.type}: beklenen ${JSON.stringify(exp)}, bulunan ${JSON.stringify(got)}`)
  }
  for (const r of records) {
    if (!r.name || r.name.length < 3) throw new Error(`${r.code}: ad okunamadı`)
    if (section.kind === 'withholding') {
      if (!r.rate) throw new Error(`${r.code}: tevkifat oranı yok`)
      const [n, d] = r.rate
      if (d !== 10 || n < 1 || n > 10) throw new Error(`${r.code}: beklenmeyen oran ${n}/${d}`)
      if ((r.code.startsWith('8') && n !== 10) || (r.code.startsWith('6') && n === 10)) {
        throw new Error(`${r.code}: kod grubu ile oran uyuşmuyor (${n}/${d})`)
      }
      withholding.push({ code: r.code, name: r.name, numerator: n, denominator: d })
    } else {
      if (r.rate) throw new Error(`${r.code}: istisna listesinde oran olmamalı`)
      exemptions.push({ code: r.code, name: r.name, type: section.type })
    }
  }
})
const dup = exemptions.map((e) => e.code).find((c, i, all) => all.indexOf(c) !== i)
if (dup) throw new Error(`yinelenen istisna kodu: ${dup}`)

const q = (value) => `'${String(value).replace(/'/g, "''")}'`
const out = [
  '-- Üretici: tools/refdata/generate-tax-code-lists-seed.mjs. Elle değiştirmeyin.',
  '-- Kaynak: GİB UBL-TR Kod Listeleri, sürüm 1.43 (Temmuz 2026).',
  '',
  'INSERT INTO base_tax_exemptions (code, name, type, is_active) VALUES',
  exemptions.map((e) => `  (${q(e.code)}, ${q(e.name)}, ${q(e.type)}, 1)`).join(',\n') + ';',
  '',
  'INSERT INTO base_withholding_types (code, name, numerator, denominator, is_active) VALUES',
  withholding.map((w) => `  (${q(w.code)}, ${q(w.name)}, ${w.numerator}, ${w.denominator}, 1)`).join(',\n') + ';',
  '',
]
const target = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../addons/base/infrastructure/migrations/0009_seed_tax_exemptions_and_withholding.sql'
)
writeFileSync(target, out.join('\n'))
console.log(`${exemptions.length} istisna/özel matrah kodu, ${withholding.length} tevkifat kodu → ${target}`)
