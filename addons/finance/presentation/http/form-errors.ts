/** Komut hatasını forma çevirir (referans modüllerle aynı kalıp). */
import { ConcurrencyError, ConflictError, DomainError, NotFoundError, ValidationError, __, dateText, decimalText, amountText } from '@atlas/kernel'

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

/** "1234.5" → "1.234,50" (yalnızca gösterim) */
export const trMoney = (value: string) => amountText(value)
/** "12.5000" → "12,50"; ölçek 4'e kadar anlamlı haneler korunur. */
export const trPrice = (value: string) => amountText(value, { max: 4 })
export const trQty = (value: string) => decimalText(value)
export const dmy = (iso: string | null | undefined) => (iso ? dateText(iso) : '')
/** "1/5" → "%20" */
export const rateLabel = (r: string) => {
  const [n, d] = r.split('/').map(Number)
  if (!d || !n) return '%0'
  return `%${decimalText(String(Math.round((n / d) * 10000) / 100))}`
}
