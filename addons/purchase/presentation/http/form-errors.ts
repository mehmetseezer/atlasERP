/** Komut hatasını forma çevirir (referans modüllerle aynı kalıp). */
import { ConcurrencyError, ConflictError, DomainError, NotFoundError, ValidationError, __, dateText, numberLocale, decimalText, amountText } from '@atlas/kernel'

export interface FormFailure {
  readonly message: string
  readonly fields: Record<string, string>
}

/** Formda gösterilecek hata; beklenmeyen hata yeniden fırlatılır (global hata eşlemesine gider). */
export function formFailure(error: unknown): FormFailure {
  if (error instanceof ValidationError) {
    const fields: Record<string, string> = {}
    for (const issue of error.issues) fields[issue.path] ??= issue.message
    return { message: error.issues.length ? __('Lütfen işaretli alanları düzeltin.') : error.message, fields }
  }
  if (error instanceof ConcurrencyError) {
    return {
      message: __('Bu kayıt siz düzenlerken başka biri tarafından değiştirildi. Sayfayı yenileyip tekrar deneyin.'),
      fields: {},
    }
  }
  if (error instanceof ConflictError || error instanceof DomainError || error instanceof NotFoundError)
    return { message: error.message, fields: {} }
  throw error
}

export const str = (v: unknown) => (typeof v === 'string' ? v : '')
export const flag = (v: unknown) => v === 'true' || v === 'on' || v === '1'
/** Adresteki virgüllü kimlikler; HTTP katmanı virgüllü değeri diziye çevirir. */
export const ids = (v: unknown) => list(v).flatMap((x) => x.split(',')).filter(Boolean)
export const list = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : typeof v === 'string' && v ? [v] : []

/** "1234.5" → "1.234,50" */
export function trMoney(value: string): string {
  const n = Number(value)
  return Number.isFinite(n) ? n.toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : value
}
/** "12.5000" → "12,50"; ölçek 4'e kadar anlamlı haneler korunur. */
export const trPrice = (value: string) => amountText(value, { max: 4 })
export const trQty = (value: string) => decimalText(value)
export const dmy = (iso: string | null | undefined) => (iso ? dateText(iso) : '')
export const rateLabel = (r: string) => {
  const [n, d] = r.split('/').map(Number)
  if (!d || !n) return '%0'
  return `%${trQty(String(Math.round((n / d) * 10000) / 100))}`
}
