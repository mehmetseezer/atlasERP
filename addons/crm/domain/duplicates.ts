/** Mükerrer aday ve cari taraması (Modül Kitapçığı crm, iş kuralı 1): e-posta, telefon ya da şirket adı aynı. */
import { __ } from '@atlas/kernel'
export interface DuplicateCandidate {
  readonly email: string
  readonly phone: string
  readonly name: string
}

/** Unvandaki şirket türü sözcükleri: "Delta Gıda A.Ş." ile "DELTA GIDA" aynı şirkettir. */
const COMPANY_WORDS = new Set(['as', 'ltd', 'sti', 'san', 'tic', 'anonim', 'limited', 'şirketi', 'sirketi', 'sanayi', 've', 'ticaret'])

const emailKey = (value: string) => value.trim().toLowerCase()
/** Ülke kodu ve baştaki sıfır yok sayılır: +90 532 … ile 0532 … aynı numaradır. */
const phoneKey = (value: string) => {
  const digits = value.replace(/\D/g, '')
  return digits.length >= 7 ? digits.slice(-10) : ''
}
export function companyKey(value: string): string {
  const words = value.toLocaleLowerCase('tr-TR').replace(/\./g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ')
  const kept = words.filter((w) => !COMPANY_WORDS.has(w.replace('ş', 's').replace('ı', 'i')) && !COMPANY_WORDS.has(w))
  return (kept.length ? kept : words).join(' ')
}

/** Eşleşen bilgilerin adları; boşsa mükerrer değildir. */
export function duplicateReasons(a: DuplicateCandidate, b: DuplicateCandidate): string[] {
  const same = (key: (v: string) => string, x: string, y: string) => key(x) !== '' && key(x) === key(y)
  return [
    ...(same(emailKey, a.email, b.email) ? ['e-posta'] : []),
    ...(same(phoneKey, a.phone, b.phone) ? ['telefon'] : []),
    ...(same(companyKey, a.name, b.name) ? [__('şirket adı')] : []),
  ]
}

/** Uzun listede eşleşen ilk kaydı bulur; `add` ile büyür. */
export function duplicateIndex<T extends DuplicateCandidate>(items: readonly T[]) {
  const keys = [
    { of: (c: DuplicateCandidate) => emailKey(c.email), seen: new Map<string, T>() },
    { of: (c: DuplicateCandidate) => phoneKey(c.phone), seen: new Map<string, T>() },
    { of: (c: DuplicateCandidate) => companyKey(c.name), seen: new Map<string, T>() },
  ]
  const add = (item: T) => {
    for (const { of, seen } of keys) {
      const key = of(item)
      if (key && !seen.has(key)) seen.set(key, item)
    }
  }
  items.forEach(add)
  return {
    add,
    find(c: DuplicateCandidate): { readonly item: T; readonly reasons: string[] } | undefined {
      const item = keys.map(({ of, seen }) => seen.get(of(c))).find((x) => x !== undefined)
      return item && { item, reasons: duplicateReasons(c, item) }
    },
  }
}
