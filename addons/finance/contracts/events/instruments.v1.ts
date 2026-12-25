/** Çek/senet bordrosu olayları (ADR-0021). Vergi numarası, hesap numarası ve karekod taşınmaz (ADR-0017). */
import { defineEvent } from '@atlas/sdk'

const KINDS = ['cheque', 'note'] as const
const DIRECTIONS = ['received', 'issued'] as const

export interface InstrumentSlipPostedV1Payload {
  readonly slipId: string
  readonly slipNo: string
  readonly direction: (typeof DIRECTIONS)[number]
  readonly kind: (typeof KINDS)[number]
  /** `receive`, `issue`, `endorse`, `to_collection`, `to_guarantee`, `collected`, `bounced`, `return`, `to_portfolio` */
  readonly type: string
  readonly date: string
  readonly cashboxId: string | null
  readonly bankAccountId: string | null
  readonly currencyCode: string
  readonly instruments: ReadonlyArray<{
    readonly instrumentId: string
    readonly serialNo: string
    readonly dueDate: string
    readonly fromState: string
    readonly toState: string
    /** Alınanda evrakı veren, verilende evrakı alan cari */
    readonly partnerId: string
    /** Evrak cirodaysa ya da bu bordroyla ciro ediliyorsa */
    readonly endorsedToPartnerId: string | null
    /** Alış/veriş günündeki kur */
    readonly rate: string
    readonly amount: string
    readonly amountLocal: string
  }>
}

export interface InstrumentSlipCancelledV1Payload {
  readonly slipId: string
  readonly slipNo: string
  readonly type: string
  /** Ters kaydın tarihi */
  readonly date: string
  readonly reason: string
}

export const InstrumentSlipPostedV1 = defineEvent<InstrumentSlipPostedV1Payload>('finance.instrument-slip-posted.v1')
export const InstrumentSlipCancelledV1 = defineEvent<InstrumentSlipCancelledV1Payload>(
  'finance.instrument-slip-cancelled.v1'
)

type Obj = Record<string, unknown>
const obj = (v: unknown, what: string): Obj => {
  if (typeof v !== 'object' || v === null) throw new Error(`${what} nesne olmalı`)
  return v as Obj
}
const text = (v: Obj, key: string): string => {
  const value = v[key]
  if (typeof value !== 'string' || value === '') throw new Error(`${key} boş olmayan metin olmalı`)
  return value
}
const optional = (v: Obj, key: string): string | null => {
  const value = v[key]
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string') throw new Error(`${key} metin olmalı`)
  return value
}
function oneOf<T extends string>(v: Obj, key: string, allowed: readonly T[]): T {
  const value = text(v, key)
  if (!allowed.includes(value as T)) throw new Error(`${key} geçersiz: ${value}`)
  return value as T
}

export function parseInstrumentSlipPostedV1(payload: unknown): InstrumentSlipPostedV1Payload {
  const v = obj(payload, 'payload')
  if (!Array.isArray(v.instruments) || !v.instruments.length) throw new Error('instruments dolu dizi olmalı')
  return {
    slipId: text(v, 'slipId'),
    slipNo: text(v, 'slipNo'),
    direction: oneOf(v, 'direction', DIRECTIONS),
    kind: oneOf(v, 'kind', KINDS),
    type: text(v, 'type'),
    date: text(v, 'date'),
    cashboxId: optional(v, 'cashboxId'),
    bankAccountId: optional(v, 'bankAccountId'),
    currencyCode: text(v, 'currencyCode'),
    instruments: v.instruments.map((raw, i) => {
      const x = obj(raw, `instruments[${i}]`)
      return {
        instrumentId: text(x, 'instrumentId'),
        serialNo: text(x, 'serialNo'),
        dueDate: text(x, 'dueDate'),
        fromState: text(x, 'fromState'),
        toState: text(x, 'toState'),
        partnerId: text(x, 'partnerId'),
        endorsedToPartnerId: optional(x, 'endorsedToPartnerId'),
        rate: text(x, 'rate'),
        amount: text(x, 'amount'),
        amountLocal: text(x, 'amountLocal'),
      }
    }),
  }
}

export function parseInstrumentSlipCancelledV1(payload: unknown): InstrumentSlipCancelledV1Payload {
  const v = obj(payload, 'payload')
  return {
    slipId: text(v, 'slipId'),
    slipNo: text(v, 'slipNo'),
    type: text(v, 'type'),
    date: text(v, 'date'),
    reason: optional(v, 'reason') ?? '',
  }
}
