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

export { dmy, trMoney } from '../../application/content-view.ts'
/** "2026-12-24T09:05:00Z" → "24.12.2026 12:05" (İstanbul) */
export const dateTime = (iso: string) =>
  iso
    ? new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso))
    : ''
