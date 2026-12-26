/**
 * Integration event sözleşmesi: payroll.termination-calculated.v1 (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

/** Muhasebe fişinin tutarları (TL): net = kıdem + ihbar + izin − `sgkEmployee` − `incomeTax` − `stampTax`. */
const ACCOUNTING = ['costCenter', 'sgkEmployee', 'sgkEmployer', 'incomeTax', 'stampTax'] as const

export interface TerminationCalculatedV1Payload {
  readonly terminationId: string
  readonly number: string
  readonly employeeId: string
  readonly lastDay: string
  readonly severance: string
  readonly noticePay: string
  readonly leavePay: string
  readonly net: string
  /** Personelin masraf merkezi kodu; yoksa boş */
  readonly costCenter?: string
  /** SGK ve işsizlik, işçi payı */
  readonly sgkEmployee?: string
  /** SGK ve işsizlik, işveren payı */
  readonly sgkEmployer?: string
  readonly incomeTax?: string
  readonly stampTax?: string
}

export const TerminationCalculatedV1 = defineEvent<TerminationCalculatedV1Payload>('payroll.termination-calculated.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseTerminationCalculatedV1(payload: unknown): TerminationCalculatedV1Payload {
  const v = (payload ?? {}) as Partial<TerminationCalculatedV1Payload>
  if (typeof v.terminationId !== 'string' || v.terminationId.length === 0) throw new Error('terminationId boş olmayan metin olmalı')
  if (typeof v.number !== 'string' || v.number.length === 0) throw new Error('number boş olmayan metin olmalı')
  if (typeof v.employeeId !== 'string' || v.employeeId.length === 0) throw new Error('employeeId boş olmayan metin olmalı')
  if (typeof v.lastDay !== 'string') throw new Error('lastDay metin olmalı')
  if (typeof v.severance !== 'string') throw new Error('severance metin olmalı')
  if (typeof v.noticePay !== 'string') throw new Error('noticePay metin olmalı')
  if (typeof v.leavePay !== 'string') throw new Error('leavePay metin olmalı')
  if (typeof v.net !== 'string') throw new Error('net metin olmalı')
  for (const key of ACCOUNTING) if (v[key] !== undefined && typeof v[key] !== 'string') throw new Error(`${key} metin olmalı`)
  return {
    terminationId: v.terminationId!,
    number: v.number!,
    employeeId: v.employeeId!,
    lastDay: v.lastDay!,
    severance: v.severance!,
    noticePay: v.noticePay!,
    leavePay: v.leavePay!,
    net: v.net!,
    ...Object.fromEntries(ACCOUNTING.flatMap((key) => (v[key] === undefined ? [] : [[key, v[key]]]))),
  }
}
