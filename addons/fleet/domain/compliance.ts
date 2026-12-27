/** Yasal takip süreleri ve hatırlatma eşikleri (iş kuralı 3; Türkiye'ye özgü). */
import { __ } from '@atlas/kernel'
import { addMonths, daysBetween } from './dates.ts'

export type ComplianceKind = 'inspection' | 'traffic_insurance' | 'casco' | 'mtv' | 'emission'
export interface VehicleClass {
  readonly usage: string
  /** Araç modelinin sınıfı */
  readonly body: string
  readonly registeredOn: string | null
}

/**
 * Boş bırakılan bitiş tarihi. Hususi otomobil ve motosiklet: ilk muayene ve emisyon tescilden 3 yıl sonra, sonrakiler 2
 * yılda bir; öbür araçlar yılda bir. Sigortalar bir yıllıktır. MTV'nin son ödeme günü taksitten gelir, hesaplanmaz.
 */
export function defaultValidTo(kind: ComplianceKind, validFrom: string, v: VehicleClass): string | null {
  if (kind === 'mtv') return null
  if (kind === 'traffic_insurance' || kind === 'casco') return addMonths(validFrom, 12)
  const slow = v.usage === 'private' && ['car', 'motorcycle'].includes(v.body)
  return addMonths(validFrom, slow ? (v.registeredOn === validFrom ? 36 : 24) : 12)
}

/** MTV iki taksittir: ocak ve temmuz sonu. Bugün taksit ayında değilse undefined. */
export function mtvInstallment(today: string): { readonly from: string; readonly due: string; readonly label: string } | undefined {
  const [year, month] = today.split('-')
  if (month === '01') return { from: `${year}-01-01`, due: `${year}-01-31`, label: __('{year} yılı 1. taksit', { year }) }
  if (month === '07') return { from: `${year}-07-01`, due: `${year}-07-31`, label: __('{year} yılı 2. taksit', { year }) }
  return undefined
}

/** "30, 15,1" → [30, 15, 1]; biçim bozuksa undefined */
export function parseReminderDays(text: string): number[] | undefined {
  const parts = text.split(',').map((p) => p.trim())
  if (parts.length > 10 || !parts.every((p) => /^\d{1,3}$/.test(p))) return undefined
  return [...new Set(parts.map(Number))].sort((a, b) => b - a)
}

/**
 * Bugün gönderilecek hatırlatmanın eşiği. Her eşik bir kez gider; iş bir gün çalışmazsa kaçan eşik ertesi gün
 * yakalanır, birden çok eşik birikmişse yalnızca en yakını gider.
 */
export function dueReminder(validTo: string, today: string, days: readonly number[], last: number | null): number | undefined {
  const left = daysBetween(today, validTo)
  if (left < 0) return undefined
  const reached = days.filter((d) => left <= d)
  const threshold = reached.length ? Math.min(...reached) : undefined
  return threshold !== undefined && (last === null || threshold < last) ? threshold : undefined
}

interface Item {
  readonly vehicleId: string
  readonly type: string
  readonly validTo: string | null
  readonly paidOn: string | null
}
/** Takip edilen kayıtlar: ödenmemiş MTV taksitleri ve her araçta her türün bitişi en geç olanı. Yenilenen kayıt düşer. */
export function current<T extends Item>(items: readonly T[]): Array<T & { readonly validTo: string }> {
  type Dated = T & { readonly validTo: string }
  const latest = new Map<string, Dated>()
  const open: Dated[] = []
  for (const item of items.filter((x): x is Dated => !!x.validTo)) {
    if (item.type === 'mtv') {
      if (!item.paidOn) open.push(item)
      continue
    }
    const key = `${item.vehicleId}:${item.type}`
    const known = latest.get(key)
    if (!known || known.validTo < item.validTo) latest.set(key, item)
  }
  return [...latest.values(), ...open].sort((a, b) => a.validTo.localeCompare(b.validTo))
}
