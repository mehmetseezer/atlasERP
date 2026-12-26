/** Kur farkı ve dönem sonu değerleme olayları; `accounting` 646 ve 656 fişini bunlardan yazar. */
import { defineEvent } from '@atlas/sdk'

export interface FxDifferencePostedV1Payload {
  readonly differenceId: string
  readonly differenceNo: string
  readonly date: string
  readonly partnerId: string
  readonly partnerRole: 'customer' | 'supplier'
  readonly currencyCode: string
  /** Yerel tutar (TRY): pozitif gelir (cari borçlanır), negatif gider (cari alacaklanır) */
  readonly amount: string
  readonly description: string
}
export interface FxDifferenceCancelledV1Payload {
  readonly differenceId: string
  readonly differenceNo: string
  readonly date: string
  readonly reason: string
}
export interface FxRevaluationPostedV1Payload {
  readonly revaluationId: string
  readonly revaluationNo: string
  readonly date: string
  readonly currencyCode: string
  readonly rate: string
  /** Cari farklarının ertesi gün geri alınması; `lines` ters işaretlidir */
  readonly reversal: boolean
  readonly lines: ReadonlyArray<{
    readonly kind: 'customer' | 'supplier' | 'cashbox' | 'bank'
    /** Cari, kasa ya da banka hesabı */
    readonly refId: string
    /** Banka hesabının türü; diğerlerinde boş */
    readonly bankAccountType: string
    /** Yerel tutar: pozitif gelir (hesap borçlanır), negatif gider */
    readonly difference: string
  }>
}
export interface FxRevaluationCancelledV1Payload {
  readonly revaluationId: string
  readonly revaluationNo: string
  readonly date: string
  readonly reversal: boolean
  readonly reason: string
}

export const FxDifferencePostedV1 = defineEvent<FxDifferencePostedV1Payload>('finance.fx-difference-posted.v1')
export const FxDifferenceCancelledV1 = defineEvent<FxDifferenceCancelledV1Payload>('finance.fx-difference-cancelled.v1')
export const FxRevaluationPostedV1 = defineEvent<FxRevaluationPostedV1Payload>('finance.fx-revaluation-posted.v1')
export const FxRevaluationCancelledV1 = defineEvent<FxRevaluationCancelledV1Payload>('finance.fx-revaluation-cancelled.v1')

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => {
  if (typeof v !== 'object' || v === null) throw new Error('nesne olmalı')
  return v as Obj
}
const text = (v: Obj, key: string): string => {
  const value = v[key]
  if (typeof value !== 'string' || value === '') throw new Error(`${key} boş olmayan metin olmalı`)
  return value
}
const any = (v: Obj, key: string): string => (typeof v[key] === 'string' ? v[key] : '')
function oneOf<T extends string>(v: Obj, key: string, allowed: readonly T[]): T {
  const value = text(v, key)
  if (!allowed.includes(value as T)) throw new Error(`${key} geçersiz: ${value}`)
  return value as T
}

export function parseFxDifferencePostedV1(payload: unknown): FxDifferencePostedV1Payload {
  const v = obj(payload)
  return {
    differenceId: text(v, 'differenceId'),
    differenceNo: text(v, 'differenceNo'),
    date: text(v, 'date'),
    partnerId: text(v, 'partnerId'),
    partnerRole: oneOf(v, 'partnerRole', ['customer', 'supplier']),
    currencyCode: text(v, 'currencyCode'),
    amount: text(v, 'amount'),
    description: any(v, 'description'),
  }
}
export function parseFxDifferenceCancelledV1(payload: unknown): FxDifferenceCancelledV1Payload {
  const v = obj(payload)
  return { differenceId: text(v, 'differenceId'), differenceNo: text(v, 'differenceNo'), date: text(v, 'date'), reason: any(v, 'reason') }
}
export function parseFxRevaluationPostedV1(payload: unknown): FxRevaluationPostedV1Payload {
  const v = obj(payload)
  if (!Array.isArray(v.lines)) throw new Error('lines dizi olmalı')
  return {
    revaluationId: text(v, 'revaluationId'),
    revaluationNo: text(v, 'revaluationNo'),
    date: text(v, 'date'),
    currencyCode: text(v, 'currencyCode'),
    rate: text(v, 'rate'),
    reversal: v.reversal === true,
    lines: v.lines.map((raw) => {
      const l = obj(raw)
      return {
        kind: oneOf(l, 'kind', ['customer', 'supplier', 'cashbox', 'bank']),
        refId: text(l, 'refId'),
        bankAccountType: any(l, 'bankAccountType'),
        difference: text(l, 'difference'),
      }
    }),
  }
}
export function parseFxRevaluationCancelledV1(payload: unknown): FxRevaluationCancelledV1Payload {
  const v = obj(payload)
  return {
    revaluationId: text(v, 'revaluationId'),
    revaluationNo: text(v, 'revaluationNo'),
    date: text(v, 'date'),
    reversal: v.reversal === true,
    reason: any(v, 'reason'),
  }
}
