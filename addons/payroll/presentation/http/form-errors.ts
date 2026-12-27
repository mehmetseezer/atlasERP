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
  const [int = '0', fraction = ''] = value.replace('-', '').split('.')
  return `${value.startsWith('-') ? '−' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${fraction.padEnd(2, '0').slice(0, 2)}`
}
export const qty = (value: string) => value.replace('.', ',')
export const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
