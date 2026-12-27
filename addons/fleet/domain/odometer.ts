/** Km okumalarının zinciri (iş kuralı 1). Kayıtlar sonradan da girilebildiği için sıra tarihe göre kurulur. */
import { __ } from '@atlas/kernel'
import { dmy } from './dates.ts'

export interface Reading {
  readonly id: string
  readonly readOn: string
  readonly value: number
  /** Gösterge değişti ya da sıfırlandı: önceki okumadan küçük olabilir */
  readonly replaced: boolean
  /** Aynı gün girilenlerin sırası */
  readonly createdAt: string
}

const order = (a: Reading, b: Reading) => a.readOn.localeCompare(b.readOn) || a.createdAt.localeCompare(b.createdAt) || a.value - b.value

export type Chain = { readonly ok: true; readonly totals: ReadonlyMap<string, number>; readonly last: Reading | undefined } | { readonly ok: false; readonly message: string }

/**
 * Her okumanın toplam km'si. Gösterge değişince yeni göstergenin değeri önceki toplama eklenir. Bir okuma öncekinden
 * küçükse zincir bozuktur.
 */
export function chain(readings: readonly Reading[]): Chain {
  const totals = new Map<string, number>()
  let previous: Reading | undefined
  for (const r of [...readings].sort(order)) {
    if (previous && !r.replaced && r.value < previous.value)
      return { ok: false, message: __('{readOn} okuması ({value} km), {readOn2} okumasından ({value2} km) küçük olamaz; gösterge değiştiyse km okuması ekranında "Sayaç değişti" ile girin', { readOn: dmy(r.readOn), value: r.value, readOn2: dmy(previous.readOn), value2: previous.value }) }
    const base = previous ? totals.get(previous.id)! : 0
    totals.set(r.id, previous ? base + (r.replaced ? r.value : r.value - previous.value) : r.value)
    previous = r
  }
  return { ok: true, totals, last: previous }
}
