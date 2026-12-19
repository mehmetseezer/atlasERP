/** Olay yüklerinin ortak doğrulayıcıları. */
export const obj = (v: unknown, what = 'payload'): Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(`${what} nesne olmalı`)
  return v as Record<string, unknown>
}
export const text = (v: Record<string, unknown>, key: string): string => {
  const value = v[key]
  if (typeof value !== 'string' || value === '') throw new Error(`${key} boş olmayan metin olmalı`)
  return value
}
export const optText = (v: Record<string, unknown>, key: string): string => {
  const value = v[key] ?? ''
  if (typeof value !== 'string') throw new Error(`${key} metin olmalı`)
  return value
}
export const nullable = (v: Record<string, unknown>, key: string): string | null =>
  v[key] === null || v[key] === undefined ? null : text(v, key)
export const arr = (v: Record<string, unknown>, key: string): Record<string, unknown>[] => {
  const value = v[key]
  if (!Array.isArray(value)) throw new Error(`${key} dizi olmalı`)
  return value.map((x, i) => obj(x, `${key}[${i}]`))
}
const DEC = /^-?\d{1,15}(\.\d{1,4})?$/
export const decimal = (v: Record<string, unknown>, key: string): string => {
  const value = text(v, key)
  if (!DEC.test(value)) throw new Error(`${key} ondalık sayı olmalı`)
  return value
}
