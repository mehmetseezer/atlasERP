#!/usr/bin/env node
/**
 * Tek Düzen Hesap Planı şablonunu üretir: addons/accounting/domain/chart-data.ts
 *
 * Kaynak: 1 Sıra No.lu Muhasebe Sistemi Uygulama Genel Tebliği (ek tebliğlerle güncel), V-B "Hesap Planı";
 * GİB mevzuat arşivindeki PDF'in metni (ayrıntı: tools/refdata/README.md).
 *
 * Kullanım:
 *   node tools/refdata/generate-chart-of-accounts.mjs tools/refdata/sources/gib-msugt-hesap-plani.txt \
 *     > addons/accounting/domain/chart-data.ts
 */
import { readFileSync } from 'node:fs'

const [file] = process.argv.slice(2)
if (!file) {
  console.error('kullanım: generate-chart-of-accounts.mjs <gib-msugt-hesap-plani.txt>')
  process.exit(1)
}

/** PDF'teki dizgi hataları; ad dışındaki hiçbir şey düzeltilmez. */
const TYPOS = [
  ['SATIŞ YE DAĞITIM', 'SATIŞ VE DAĞITIM'],
  ['DÜŞÜKLÜGÜ', 'DÜŞÜKLÜĞÜ'],
  ['İŞCİLİK', 'İŞÇİLİK'],
  ['MAMÜLLER', 'MAMULLER'],
  ['GİDERLERİ(-)', 'GİDERLERİ (-)'],
  ['KARLAR', 'KÂRLAR'],
]
const rows = new Map()
let last
for (const line of readFileSync(file, 'utf8').split('\n')) {
  if (line.startsWith('#') || line.startsWith('B –') || line.trim() === '') continue
  // "170-177 …" proje başına kullanılan aralıktır; ilk kod yüklenir, kalanını şirket açar.
  const m = /^\s*(\d{3})\s*-\s*\d{3}\s+(.+)$/.exec(line) ?? /^\s*(\d{1,3})\s*[.-]?\s*(.*)$/.exec(line)
  if (m) {
    const name = m[2].trim()
    last = undefined
    if (!name || name === '(SERBEST)') continue
    if (rows.has(m[1])) throw new Error(`kod iki kez: ${m[1]}`)
    rows.set((last = m[1]), name)
  } else if (last) rows.set(last, `${rows.get(last)} ${line.trim()}`)
}

const LOWER = new Set(['ve', 'veya', 'ile'])
const word = (w) => (LOWER.has(w) ? w : w.replace(/^(\(?)(\p{L})/u, (_, p, c) => p + c.toLocaleUpperCase('tr')))
function title(raw) {
  let text = raw.replace(/\s+/g, ' ').replace(/\.$/, '')
  for (const [from, to] of TYPOS) text = text.replace(from, to)
  return text
    .split(' ')
    .map((w) => (/^(KDV|M\.D\.V\.|\(?7\/[AB])$/.test(w) ? w : word(w.toLocaleLowerCase('tr'))))
    .join(' ')
}

const codes = [...rows.keys()].sort()
const accounts = codes.filter((c) => c.length === 3)
/** Kaynaktaki adı dolu ana hesap sayısı; tebliğ değişirse listeye bakılarak güncellenir. */
const EXPECTED = 271
if (accounts.length !== EXPECTED) throw new Error(`ana hesap sayısı ${accounts.length}, beklenen ${EXPECTED}`)
for (const c of codes)
  for (let n = 1; n < c.length; n++) if (!rows.has(c.slice(0, n))) throw new Error(`${c} için ${c.slice(0, n)} yok`)

const q = (s) => `'${s.replace(/'/g, "\\'")}'`
console.log(`/** Üretici: tools/refdata/generate-chart-of-accounts.mjs. Elle değiştirmeyin. Kaynak: 1 Sıra No.lu MSUGT, V-B. */
export const CHART: ReadonlyArray<readonly [code: string, name: string]> = [
${codes.map((c) => `  [${q(c)}, ${q(title(rows.get(c)))}],`).join('\n')}
]`)
