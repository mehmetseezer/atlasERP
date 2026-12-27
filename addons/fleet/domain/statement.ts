/** Yakıt kartı ekstresinin satırları (iş kuralı 4): sütunlar başlık adından ya da sabit sıradan tanınır. */
import { __, sourceText, spellings } from '@atlas/kernel'

export const STATEMENT_COLUMNS = [
  { key: 'plate', label: sourceText('Plaka'), names: ['plaka', 'araç plaka', 'plaka no'] },
  { key: 'fueledOn', label: sourceText('Tarih'), names: ['tarih', 'işlem tarihi', 'alım tarihi'] },
  { key: 'liters', label: sourceText('Miktar'), names: ['miktar', 'litre', 'miktar (lt)', 'lt'] },
  { key: 'amount', label: sourceText('Tutar'), names: ['tutar', 'toplam tutar', 'tutar (tl)'] },
  { key: 'odometer', label: sourceText('Km'), names: ['km', 'kilometre', 'araç km'] },
  { key: 'station', label: sourceText('İstasyon'), names: ['istasyon', 'istasyon adı', 'bayi'] },
  { key: 'cardNo', label: sourceText('Kart no'), names: ['kart no', 'kart', 'kart numarası'] },
  { key: 'receiptNo', label: sourceText('Fiş no'), names: ['fiş no', 'fiş', 'fatura no', 'belge no'] },
] as const
export type StatementColumn = (typeof STATEMENT_COLUMNS)[number]['key']
export interface StatementLine {
  readonly plate: string
  readonly fueledOn: string
  readonly liters: string
  readonly amount: string
  readonly odometer?: number
  readonly station: string
  readonly cardNo: string
  readonly receiptNo: string
}
export interface StatementIssue {
  /** Dosyadaki satır; başlık 1'dir */
  readonly row: number
  readonly field: string
  readonly message: string
}

/** "31.12.2026", "31/12/2026 14:05" ve "2026-12-31" okunur; saat atılır. */
export function readDate(text: string): string | undefined {
  const t = text.trim().split(/[ T]/)[0]!
  const m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(t)
  const iso = m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : t
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return undefined
  const at = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(iso) ? iso : undefined
}

/** "1.234,56" ve "1234.56" → "1234.56". Virgül varsa ondalık ayırıcı odur; "1.234" gibi belirsiz değer okunmaz. */
export function readDecimal(text: string): string | undefined {
  const t = text.replace(/\s|TL|₺/g, '')
  if (/^(\d{1,3}(\.\d{3})+|\d{1,13}),\d{1,4}$/.test(t)) return t.replaceAll('.', '').replace(',', '.')
  if (/^\d{1,13}(\.(\d{1,2}|\d{4}))?$/.test(t)) return t
  return undefined
}

const fold = (s: string) => s.trim().toLocaleLowerCase('tr')

/** İlk satır başlıktır; `byOrder` ise sütun adlarına bakılmaz, sıra STATEMENT_COLUMNS sırasıdır. */
export function readStatement(table: ReadonlyArray<readonly string[]>, byOrder: boolean): { lines: StatementLine[]; issues: StatementIssue[] } {
  const [header = [], ...body] = table
  const at = new Map<StatementColumn, number>(
    STATEMENT_COLUMNS.flatMap(({ key, label, names }, i): Array<[StatementColumn, number]> => {
      const index = byOrder ? i : header.findIndex((h) => [...names, ...spellings(label)].includes(fold(h)))
      return index >= 0 && index < header.length ? [[key, index]] : []
    })
  )
  const missing = STATEMENT_COLUMNS.slice(0, 4).filter((c) => !at.has(c.key))
  if (missing.length) return { lines: [], issues: missing.map((c) => ({ row: 1, field: __(c.label), message: __('sütun bulunamadı') })) }
  const issues: StatementIssue[] = []
  const lines = body.flatMap((cells, i): StatementLine[] => {
    const cell = (key: StatementColumn) => (cells[at.get(key) ?? -1] ?? '').trim()
    const wrong = (key: StatementColumn, message: string) => {
      issues.push({ row: i + 2, field: __(STATEMENT_COLUMNS.find((c) => c.key === key)!.label), message })
    }
    const [plate, fueledOn, liters, amount] = [cell('plate'), readDate(cell('fueledOn')), readDecimal(cell('liters')), readDecimal(cell('amount'))]
    if (!plate || plate.length > 20) wrong('plate', plate ? __('en çok 20 karakter') : __('boş'))
    if (!fueledOn) wrong('fueledOn', __('GG.AA.YYYY biçiminde olmalı'))
    if (!liters || !/[1-9]/.test(liters)) wrong('liters', __('sıfırdan büyük sayı olmalı (örnek: 42,50)'))
    if (!amount) wrong('amount', __('sayı olmalı (örnek: 1.850,75)'))
    const km = cell('odometer').replace(/[.\s]/g, '')
    if (km && !/^\d{1,7}$/.test(km)) wrong('odometer', __('tam sayı olmalı'))
    for (const key of ['station', 'cardNo', 'receiptNo'] as const) if (cell(key).length > 200) wrong(key, __('en çok 200 karakter'))
    if (!fueledOn || !liters || !amount) return []
    // Bayi km sormadıysa ekstrede 0 gelir.
    return [{ plate, fueledOn, liters, amount, ...(Number(km) > 0 ? { odometer: Number(km) } : {}), station: cell('station'), cardNo: cell('cardNo'), receiptNo: cell('receiptNo') }]
  })
  return { lines, issues }
}
