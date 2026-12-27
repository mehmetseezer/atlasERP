/** Muayene kararı (iş kuralı 3). Saf TypeScript, I/O yok; miktarlar ölçek 4. */
import { __ } from '@atlas/kernel'
import { QTY, format, parse } from './decimal.ts'

export interface Findings {
  readonly lotQty: string
  readonly acceptNumber: number
  /** Girilmemiş ölçüm */
  readonly missing: number
  /** En az bir özelliği uygun olmayan numune */
  readonly defects: number
  /** Kritik özelliği uygun olmayan numune */
  readonly criticalDefects: number
  /** Ayar: kritik özellikte tek ret tüm partiyi reddeder */
  readonly criticalRejectsAll: boolean
  readonly serials: readonly string[]
}

export type Decision =
  | { readonly kind: 'accept' }
  | { readonly kind: 'deviate' }
  | { readonly kind: 'reject'; readonly qtyRejected: string; readonly rejectedSerials: readonly string[] }

export interface Outcome {
  readonly accepted: string
  readonly rejected: string
}

export const serialsOf = (text: string): string[] => [...new Set(text.split(/[\s,;]+/).filter(Boolean))]

/** Karar kurallara uymuyorsa hata metni, uyuyorsa kabul ve ret miktarı. */
export function decide(f: Findings, d: Decision): Outcome | { readonly problem: string } {
  const lot = parse(f.lotQty, QTY)
  const whole = f.criticalRejectsAll && f.criticalDefects > 0
  if (d.kind !== 'reject') {
    if (whole) return { problem: __('Kritik özellikte uygun olmayan numune var; partinin tamamı reddedilmeli.') }
    if (f.missing > 0) return { problem: __('{missing} ölçüm girilmemiş; karar için bütün numuneler ölçülmeli.', { missing: f.missing }) }
    if (d.kind === 'accept' && f.defects > f.acceptNumber)
      return { problem: __('Uygun olmayan numune {defects}, kabul sayısı {acceptNumber}. Partiyi reddedin ya da sapma onayıyla şartlı kabul edin.', { defects: f.defects, acceptNumber: f.acceptNumber }) }
    return { accepted: format(lot, QTY), rejected: '0' }
  }
  const rejected = parse(d.qtyRejected, QTY)
  if (rejected <= 0n || rejected > lot) return { problem: __('Ret miktarı en çok {QTY} olabilir.', { QTY: format(lot, QTY) }) }
  if (whole && rejected !== lot) return { problem: __('Kritik özellikte uygun olmayan numune var; partinin tamamı ({QTY}) reddedilmeli.', { QTY: format(lot, QTY) }) }
  if (rejected < lot) {
    if (f.missing > 0) return { problem: __('{missing} ölçüm girilmemiş; kısmi ret için bütün numuneler ölçülmeli.', { missing: f.missing }) }
    if (f.serials.length) {
      if (parse(String(d.rejectedSerials.length), QTY) !== rejected) return { problem: __('Reddedilen seri numarası sayısı ret miktarına eşit olmalı.') }
      const unknown = d.rejectedSerials.filter((s) => !f.serials.includes(s))
      if (unknown.length) return { problem: __('Bu muayenede olmayan seri numarası: {unknown}', { unknown: unknown.join(', ') }) }
    }
  }
  return { accepted: format(lot - rejected, QTY), rejected: format(rejected, QTY) }
}
