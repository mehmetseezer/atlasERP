import { ValidationError } from '@atlas/kernel'
import type { CreateNoteInput } from '../../../contracts/index.ts'

const ALLOWED = new Set(['title', 'body'])
const TITLE_MAX = 120
const BODY_MAX = 2000

/**
 * Form girdisi şeması (PDF 8.10): bilinmeyen alanlar reddedilir; tip ve boyut
 * sınırları uygulanır. İş kuralları (örn. boş başlık) domain'de kalır.
 */
export function validateCreateNoteForm(body: Readonly<Record<string, unknown>>): CreateNoteInput {
  const unknown = Object.keys(body).filter((key) => !ALLOWED.has(key))
  if (unknown.length > 0) {
    throw new ValidationError('Formda beklenmeyen alanlar var.', unknown.map((path) => ({ path, message: 'bilinmeyen alan' })))
  }
  const title = body.title ?? ''
  const text = body.body ?? ''
  if (typeof title !== 'string' || title.length > TITLE_MAX) {
    throw new ValidationError('Başlık geçersiz.', [{ path: 'title', message: `en fazla ${TITLE_MAX} karakterlik metin` }])
  }
  if (typeof text !== 'string' || text.length > BODY_MAX) {
    throw new ValidationError('Not metni geçersiz.', [{ path: 'body', message: `en fazla ${BODY_MAX} karakterlik metin` }])
  }
  return { title, ...(text ? { body: text } : {}) }
}
