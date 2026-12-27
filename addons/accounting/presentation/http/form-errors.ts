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
export const dmy = (iso: string | null | undefined) => (iso ? dateText(iso) : '')
/** Borç eksi alacak bakiyesi: "1.234,50 B", "1.234,50 A", sıfırda yalnızca tutar */
export function balanceText(value: string): string {
  if (!/[1-9]/.test(value)) return trMoney('0')
  return value.startsWith('-') ? `${trMoney(value.slice(1))} A` : `${trMoney(value)} B`
}
/** "1/5" → "%20" */
export const rateLabel = (r: string) => {
  const [n, d] = r.split('/').map(Number)
  if (!d || !n) return '%0'
  return `%${decimalText(String(Math.round((n / d) * 10000) / 100))}`
}
