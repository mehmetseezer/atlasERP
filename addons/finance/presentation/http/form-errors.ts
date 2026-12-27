/** Komut hatasını forma çevirir (referans modüllerle aynı kalıp). */
import { ConcurrencyError, ConflictError, DomainError, NotFoundError, ValidationError, __ } from '@atlas/kernel'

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
export function trMoney(value: string): string {
  const neg = value.startsWith('-')
  const [i = '0', f = ''] = (neg ? value.slice(1) : value).split('.')
  const int = i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${neg ? '−' : ''}${int},${f.padEnd(2, '0').slice(0, 2)}`
}
/** "12.5000" → "12,50"; ölçek 4'e kadar anlamlı haneler korunur. */
export function trPrice(value: string): string {
  const [int = '0', frac = ''] = value.split('.')
  return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${frac.replace(/0+$/, '').padEnd(2, '0')}`
}
export const trQty = (value: string) => value.replace('.', ',')
export const dmy = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')
/** "1/5" → "%20" */
export const rateLabel = (r: string) => {
  const [n, d] = r.split('/').map(Number)
  if (!d || !n) return '%0'
  return `%${String(Math.round((n / d) * 10000) / 100).replace('.', ',')}`
}
