import { ConcurrencyError, ConflictError, DomainError, NotFoundError, ValidationError, __ } from '@atlas/kernel'

export interface FormFailure {
  readonly message: string
  readonly fields: Record<string, string>
  /** Mükerrer kayıt hatasında mevcut cari (kabul kriteri 1: hata mevcut kartın bağlantısını verir) */
  readonly existingPartnerId?: string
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
  if (error instanceof ConflictError) {
    const id = error.details.partnerId
    return { message: error.message, fields: {}, ...(typeof id === 'string' ? { existingPartnerId: id } : {}) }
  }
  if (error instanceof DomainError || error instanceof NotFoundError) return { message: error.message, fields: {} }
  throw error
}

export const str = (v: unknown) => (typeof v === 'string' ? v : '')
export const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : typeof v === 'string' ? [v] : []
export const flag = (v: unknown) => v === 'true' || v === 'on' || v === '1'
