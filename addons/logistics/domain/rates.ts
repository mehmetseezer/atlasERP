/** Müşterinin hat fiyatından işin tutarı (ADR-0078). Saf TypeScript, I/O yok. Tutarlar KDV hariç TL'dir. */
import { Money } from '@atlas/kernel'
import { CURRENCY } from './profit.ts'

export interface LaneRate {
  readonly loadPlace: string
  readonly unloadPlace: string
  readonly body: string | null
  readonly basis: 'trip' | 'ton' | 'pallet'
  readonly price: string
  readonly validFrom: string
  readonly validTo: string | null
}
export interface LaneJob {
  readonly loadPlace: string
  readonly unloadPlace: string
  readonly body: string | null
  readonly loadOn: string
  readonly weightKg: string | null
  readonly pallets: number | null
}

/** "Gebze, Kocaeli" -> gebze, kocaeli */
const parts = (place: string) => place.split(/[,/]/).map((x) => x.trim().toLocaleLowerCase('tr')).filter(Boolean)
const covers = (lane: string, place: string) => {
  const at = new Set(parts(place))
  const wanted = parts(lane)
  return wanted.length > 0 && wanted.every((x) => at.has(x))
}
const detail = (r: LaneRate) => (parts(r.loadPlace).length + parts(r.unloadPlace).length) * 2 + (r.body ? 1 : 0)

/** İşe uyan fiyat: önce yeri en ayrıntılı ve aracı belirtilmiş olan, eşitse en yeni başlayan */
export function pickRate<R extends LaneRate>(rates: readonly R[], job: LaneJob): R | undefined {
  return rates
    .filter((r) => r.validFrom <= job.loadOn && (!r.validTo || r.validTo >= job.loadOn) && (!r.body || r.body === job.body) && covers(r.loadPlace, job.loadPlace) && covers(r.unloadPlace, job.unloadPlace))
    .sort((a, b) => detail(b) - detail(a) || (a.validFrom < b.validFrom ? 1 : a.validFrom > b.validFrom ? -1 : 0))[0]
}

/** Ağırlık ya da palet yazılmadıysa hesaplanamaz */
export function rateAmount(rate: LaneRate, job: Pick<LaneJob, 'weightKg' | 'pallets'>): string | null {
  const price = Money.parse(rate.price, CURRENCY)
  if (rate.basis === 'trip') return price.toDecimalString()
  if (rate.basis === 'pallet') return job.pallets ? price.multiply(job.pallets).toDecimalString() : null
  const grams = Math.round(Number(job.weightKg ?? 0) * 1000)
  return grams > 0 ? price.multiply({ numerator: grams, denominator: 1_000_000 }).toDecimalString() : null
}
