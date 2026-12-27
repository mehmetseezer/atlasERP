/**
 * Gizli alan (ADR-0017): kolonda şifreli durur (`TableOptions.sealed`), sözleşmede ve ekranda maskeli görünür. Maskeli
 * değer olduğu gibi geri gönderilirse kayıttaki değer korunur; böylece kaydı düzenleyenin açık değeri görmesi gerekmez.
 */
import { isValidIban, isValidTckn, normalizeIban, ValidationError, __, translated } from '@atlas/kernel'
import type { AuditChanges } from './audit.ts'
import type { InputReader } from './input.ts'

export const SECRET_FORMATS = ['tckn', 'iban', 'text'] as const
export type SecretFormat = (typeof SECRET_FORMATS)[number]

interface Rule {
  /** Maskede açık kalan son hane sayısı */
  readonly keep: number
  readonly normalize: (value: string) => string
  readonly valid: (value: string) => boolean
  readonly message: string
}
const RULES: Readonly<Record<SecretFormat, Rule>> = translated({
  tckn: { keep: 2, normalize: (v) => v.replace(/\s+/g, ''), valid: isValidTckn, message: 'geçerli bir TCKN ya da yabancı kimlik numarası değil' },
  iban: { keep: 4, normalize: normalizeIban, valid: isValidIban, message: 'geçerli bir IBAN değil' },
  text: { keep: 2, normalize: (v) => v.trim(), valid: () => true, message: '' },
})
const MASK = '****'

/** Yalnızca son haneler görünür. Serbest metnin uzunluğu, kısa değerin hiçbir hanesi belli olmaz. */
export function maskSecret(value: string, format: SecretFormat): string {
  if (!value) return ''
  const { keep } = RULES[format]
  const stars = format === 'text' ? 8 : Math.max(MASK.length, value.length - keep)
  return '*'.repeat(stars) + (value.length >= keep * 4 ? value.slice(-keep) : '')
}

const isMasked = (value: string) => value.startsWith(MASK)

/** Aranan ve saklanan değerin ortak yazımı: boşluksuz TCKN, boşluksuz ve büyük harfli IBAN. */
export const normalizeSecret = (value: string, format: SecretFormat): string => RULES[format].normalize(value)

/** Girdideki gizli alan. Maskeli değer geçer; karşılığı `keepSecret` ile kayıttan bulunur. */
export function readSecret(r: InputReader, path: string, { format, required }: { readonly format: SecretFormat; readonly required?: boolean }): string {
  const raw = r.text(path, { ...(required ? { required } : {}), max: 200 }) ?? ''
  if (!raw || isMasked(raw)) return raw
  const value = normalizeSecret(raw, format)
  if (!RULES[format].valid(value)) r.issues.push({ path, message: RULES[format].message })
  return value
}

/** Saklanacak değer: maskeli gelen değer kayıttakiyle aynı maskeyi taşıyorsa kayıttaki değer, yoksa hata. */
export function keepSecret(path: string, format: SecretFormat, given: string, current = ''): string {
  if (!isMasked(given)) return given
  if (current && given === maskSecret(current, format)) return current
  throw new ValidationError(__('Geçersiz girdi'), [{ path, message: __('maskeli değer kaydedilemez; tamamını yazın') }])
}

const HIDDEN = '[gizli]'
/** Denetim kaydına değer değil, yalnızca değişen gizli alanın adı yazılır. `columns`: alan adı → kolon */
export function secretChanges<R extends object>(before: R, after: R, columns: Readonly<Record<string, keyof R>>): AuditChanges {
  const changed = Object.entries(columns).filter(([, column]) => before[column] !== after[column])
  return Object.fromEntries(changed.map(([name, column]) => [name, { before: before[column] ? HIDDEN : '', after: after[column] ? HIDDEN : '' }]))
}
