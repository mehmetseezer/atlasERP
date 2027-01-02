/** Seferin bilgi ve belge denetimi. Saf TypeScript, I/O yok. */
import { __, dateText } from '@atlas/kernel'

export type CheckState = 'ok' | 'soon' | 'warn' | 'missing' | 'expired' | 'unknown'
export interface Check {
  readonly label: string
  readonly state: CheckState
  readonly detail: string
  /** Denetlenen belgenin sahibi ve türü; "Belge ekle" bu değerlerle açılır */
  readonly document?: { readonly owner: string; readonly ownerId: string; readonly type: string }
}

/** Kısa süre kaldı uyarısının eşiği (gün) */
const SOON = 30
const DAY = 86_400_000

/** Süreli belge; `validTo` verilmemişse belge süresizdir. */
export function documentCheck(label: string, found: { readonly validTo: string | null } | undefined, today: string, missing: 'missing' | 'unknown' = 'missing'): Check {
  if (!found) return { label, state: missing, detail: missing === 'missing' ? __('Kayıt yok') : __('Görme izniniz yok') }
  if (!found.validTo) return { label, state: 'ok', detail: __('Var, süresiz') }
  if (found.validTo < today) return { label, state: 'expired', detail: __('{date} tarihinde doldu', { date: dateText(found.validTo) }) }
  const days = Math.round((Date.parse(found.validTo) - Date.parse(today)) / DAY)
  return { label, state: days <= SOON ? 'soon' : 'ok', detail: __('{date} tarihine kadar geçerli', { date: dateText(found.validTo) }) }
}

export const infoCheck = (label: string, value: string | null | undefined, empty: string = __('Girilmedi')): Check =>
  value ? { label, state: 'ok', detail: value } : { label, state: 'missing', detail: empty }

/** Aynı belgeden birden çok varsa en geç biteni geçerlidir; süresiz belge hepsinden sonradır. */
export function latest<T extends { readonly validTo: string | null }>(rows: readonly T[]): T | undefined {
  return rows.reduce<T | undefined>((best, row) => (!best || (best.validTo !== null && (row.validTo === null || row.validTo > best.validTo)) ? row : best), undefined)
}

/** C1 ve K2, yalnızca kendi yükünü taşıyanın belgesidir; başkasının yükü için iş verilemez. */
export const CARRIES_OWN_GOODS_ONLY: ReadonlySet<string> = new Set(['C1', 'K2'])
