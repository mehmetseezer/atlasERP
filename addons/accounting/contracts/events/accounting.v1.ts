/** accounting olayları (Modül Kitapçığı accounting, "Sözleşmeler"). */
import { defineEvent } from '@atlas/sdk'

export interface EntryPostedV1Payload {
  readonly entryId: string
  readonly entryNo: string
  readonly date: string
  readonly type: string
  /** Yerel para */
  readonly total: string
  /** Ters fişse asıl fişin kimliği */
  readonly reversalOfId: string | null
  /** Elle girilen fişte null */
  readonly source: { readonly module: string; readonly type: string; readonly id: string } | null
}
export interface PeriodLockedV1Payload {
  readonly periodId: string
  readonly startDate: string
  readonly endDate: string
  readonly status: 'open' | 'soft_locked' | 'locked'
  /** Tek tek kilitlenen modüller; dönem bütünüyle kilitliyse boş */
  readonly modules: readonly string[]
}
export interface PeriodReopenedV1Payload {
  readonly periodId: string
  readonly startDate: string
  readonly endDate: string
  readonly reason: string
}

export interface FiscalYearClosedV1Payload {
  readonly fiscalYearId: string
  readonly year: number
  readonly endDate: string
  /** Kâr artı, zarar eksi; yerel para */
  readonly netProfit: string
}

export const EntryPostedV1 = defineEvent<EntryPostedV1Payload>('accounting.entry-posted.v1')
export const PeriodLockedV1 = defineEvent<PeriodLockedV1Payload>('accounting.period-locked.v1')
export const PeriodReopenedV1 = defineEvent<PeriodReopenedV1Payload>('accounting.period-reopened.v1')
export const FiscalYearClosedV1 = defineEvent<FiscalYearClosedV1Payload>('accounting.fiscal-year-closed.v1')

type Obj = Record<string, unknown>
const obj = (v: unknown, what = 'payload'): Obj => {
  if (typeof v !== 'object' || v === null) throw new Error(`${what} nesne olmalı`)
  return v as Obj
}
const text = (v: Obj, key: string): string => {
  const value = v[key]
  if (typeof value !== 'string' || value === '') throw new Error(`${key} boş olmayan metin olmalı`)
  return value
}

export function parseEntryPostedV1(payload: unknown): EntryPostedV1Payload {
  const v = obj(payload)
  const s = v.source ? obj(v.source, 'source') : null
  return {
    entryId: text(v, 'entryId'),
    entryNo: text(v, 'entryNo'),
    date: text(v, 'date'),
    type: text(v, 'type'),
    total: text(v, 'total'),
    reversalOfId: v.reversalOfId ? text(v, 'reversalOfId') : null,
    source: s ? { module: text(s, 'module'), type: text(s, 'type'), id: text(s, 'id') } : null,
  }
}
export function parsePeriodLockedV1(payload: unknown): PeriodLockedV1Payload {
  const v = obj(payload)
  const status = text(v, 'status')
  if (status !== 'open' && status !== 'soft_locked' && status !== 'locked') throw new Error(`status geçersiz: ${status}`)
  if (!Array.isArray(v.modules) || v.modules.some((m) => typeof m !== 'string'))
    throw new Error('modules metin dizisi olmalı')
  return {
    periodId: text(v, 'periodId'),
    startDate: text(v, 'startDate'),
    endDate: text(v, 'endDate'),
    status,
    modules: v.modules as string[],
  }
}
export function parsePeriodReopenedV1(payload: unknown): PeriodReopenedV1Payload {
  const v = obj(payload)
  return {
    periodId: text(v, 'periodId'),
    startDate: text(v, 'startDate'),
    endDate: text(v, 'endDate'),
    reason: text(v, 'reason'),
  }
}
export function parseFiscalYearClosedV1(payload: unknown): FiscalYearClosedV1Payload {
  const v = obj(payload)
  if (typeof v.year !== 'number' || !Number.isInteger(v.year)) throw new Error('year tam sayı olmalı')
  return {
    fiscalYearId: text(v, 'fiscalYearId'),
    year: v.year,
    endDate: text(v, 'endDate'),
    netProfit: text(v, 'netProfit'),
  }
}
