/** Markalı kimlik tipi. Değerler ULID (TEXT) olarak üretilir (PDF 3.4, 7.3). */
declare const brand: unique symbol
export type Id<Tag extends string = string> = string & { readonly [brand]: Tag }

const ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/

export function isUlid(value: string): boolean {
  return ULID_PATTERN.test(value)
}

export function asId<Tag extends string>(value: string): Id<Tag> {
  if (!isUlid(value)) throw new TypeError(`Geçersiz kimlik (ULID bekleniyor): ${value}`)
  return value as Id<Tag>
}
