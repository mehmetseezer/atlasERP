/** Tahsilat/ödeme, kasa-banka fişi ve virman olayları; `accounting` `*-posted` / `*-cancelled` kalıbını dinler. */
import { defineEvent } from '@atlas/sdk'

export interface PaymentPostedV1Payload {
  readonly paymentId: string
  readonly paymentNo: string
  readonly direction: 'in' | 'out'
  readonly method: string
  readonly partnerId: string
  readonly date: string
  readonly cashboxId: string | null
  readonly bankAccountId: string | null
  /** Banka hesabının türü (`current`, `pos`, `credit_card`); kasada ve eski olayda boş */
  readonly bankAccountType?: string
  readonly currencyCode: string
  readonly rate: string
  readonly amount: string
  readonly amountLocal: string
  /** Kesinleşme anında dağıtılmayan tutar */
  readonly advance: string
  /** Kesinleşme anında kapatılan faturalar */
  readonly allocations: ReadonlyArray<{
    readonly invoiceId: string
    readonly invoiceNo: string
    readonly amount: string
    readonly fxDiff: string
  }>
}

export interface PaymentCancelledV1Payload {
  readonly paymentId: string
  readonly paymentNo: string
  readonly direction: 'in' | 'out'
  readonly partnerId: string
  readonly date: string
  readonly reason: string
}

export interface CashEntryPostedV1Payload {
  readonly entryId: string
  readonly entryNo: string
  readonly type: 'in' | 'out' | 'transfer'
  readonly date: string
  readonly cashboxId: string | null
  readonly bankAccountId: string | null
  readonly targetCashboxId: string | null
  readonly targetBankAccountId: string | null
  /** Banka hesabının türü (`current`, `pos`, `credit_card`, `loan`); kasada ve eski olayda boş */
  readonly bankAccountType?: string
  readonly targetBankAccountType?: string
  readonly currencyCode: string
  readonly rate: string
  readonly amount: string
  readonly amountLocal: string
  readonly description: string
  /** Fiş ödeme taleplerini kapatıyorsa talepleri açan modül (ör. `payroll`); talepsiz ya da karışık fişte yoktur */
  readonly requestedBy?: string
  /** Fişin kapattığı ödeme talepleri, kaynak türüne göre toplanmış (ör. `payroll.slip`, `hr.expense`) */
  readonly settles?: ReadonlyArray<{ readonly sourceType: string; readonly amount: string }>
  /** Paranın karşılığı (`CashPurposeOptions`); seçilmediyse yoktur */
  readonly purpose?: string
}

export interface CashEntryCancelledV1Payload {
  readonly entryId: string
  readonly entryNo: string
  readonly type: 'in' | 'out' | 'transfer'
  readonly date: string
  readonly reason: string
}

export const PaymentPostedV1 = defineEvent<PaymentPostedV1Payload>('finance.payment-posted.v1')
export const PaymentCancelledV1 = defineEvent<PaymentCancelledV1Payload>('finance.payment-cancelled.v1')
/** Kasa fişi ve elle girilen banka hareketi (`type`: in, out) */
export const CashEntryPostedV1 = defineEvent<CashEntryPostedV1Payload>('finance.cash-entry-posted.v1')
export const CashEntryCancelledV1 = defineEvent<CashEntryCancelledV1Payload>('finance.cash-entry-cancelled.v1')
/** Virman (`type`: transfer); kaynak ve hedef kasa ya da banka olabilir */
export const BankTransferPostedV1 = defineEvent<CashEntryPostedV1Payload>('finance.bank-transfer-posted.v1')
export const BankTransferCancelledV1 = defineEvent<CashEntryCancelledV1Payload>('finance.bank-transfer-cancelled.v1')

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
const any = (v: Obj, key: string): string => {
  const value = v[key]
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new Error(`${key} metin olmalı`)
  return value
}
function oneOf<T extends string>(v: Obj, key: string, allowed: readonly T[]): T {
  const value = text(v, key)
  if (!allowed.includes(value as T)) throw new Error(`${key} geçersiz: ${value}`)
  return value as T
}

export function parsePaymentPostedV1(payload: unknown): PaymentPostedV1Payload {
  const v = obj(payload, 'payload')
  if (!Array.isArray(v.allocations)) throw new Error('allocations dizi olmalı')
  return {
    paymentId: text(v, 'paymentId'),
    paymentNo: text(v, 'paymentNo'),
    direction: oneOf(v, 'direction', ['in', 'out']),
    method: text(v, 'method'),
    partnerId: text(v, 'partnerId'),
    date: text(v, 'date'),
    cashboxId: any(v, 'cashboxId') || null,
    bankAccountId: any(v, 'bankAccountId') || null,
    bankAccountType: any(v, 'bankAccountType'),
    currencyCode: text(v, 'currencyCode'),
    rate: text(v, 'rate'),
    amount: text(v, 'amount'),
    amountLocal: text(v, 'amountLocal'),
    advance: text(v, 'advance'),
    allocations: v.allocations.map((raw, i) => {
      const a = obj(raw, `allocations[${i}]`)
      return {
        invoiceId: text(a, 'invoiceId'),
        invoiceNo: text(a, 'invoiceNo'),
        amount: text(a, 'amount'),
        fxDiff: text(a, 'fxDiff'),
      }
    }),
  }
}

export function parsePaymentCancelledV1(payload: unknown): PaymentCancelledV1Payload {
  const v = obj(payload, 'payload')
  return {
    paymentId: text(v, 'paymentId'),
    paymentNo: text(v, 'paymentNo'),
    direction: oneOf(v, 'direction', ['in', 'out']),
    partnerId: text(v, 'partnerId'),
    date: text(v, 'date'),
    reason: any(v, 'reason'),
  }
}

export function parseCashEntryPostedV1(payload: unknown): CashEntryPostedV1Payload {
  const v = obj(payload, 'payload')
  return {
    entryId: text(v, 'entryId'),
    entryNo: text(v, 'entryNo'),
    type: oneOf(v, 'type', ['in', 'out', 'transfer']),
    date: text(v, 'date'),
    cashboxId: any(v, 'cashboxId') || null,
    bankAccountId: any(v, 'bankAccountId') || null,
    targetCashboxId: any(v, 'targetCashboxId') || null,
    targetBankAccountId: any(v, 'targetBankAccountId') || null,
    bankAccountType: any(v, 'bankAccountType'),
    targetBankAccountType: any(v, 'targetBankAccountType'),
    currencyCode: text(v, 'currencyCode'),
    rate: text(v, 'rate'),
    amount: text(v, 'amount'),
    amountLocal: text(v, 'amountLocal'),
    description: any(v, 'description'),
    ...(any(v, 'requestedBy') ? { requestedBy: any(v, 'requestedBy') } : {}),
    ...(Array.isArray(v.settles)
      ? { settles: v.settles.map((s) => obj(s, 'settles')).map((s) => ({ sourceType: text(s, 'sourceType'), amount: text(s, 'amount') })) }
      : {}),
    ...(any(v, 'purpose') ? { purpose: any(v, 'purpose') } : {}),
  }
}

export function parseCashEntryCancelledV1(payload: unknown): CashEntryCancelledV1Payload {
  const v = obj(payload, 'payload')
  return {
    entryId: text(v, 'entryId'),
    entryNo: text(v, 'entryNo'),
    type: oneOf(v, 'type', ['in', 'out', 'transfer']),
    date: text(v, 'date'),
    reason: any(v, 'reason'),
  }
}
