/**
 * Finansın yayımladığı olaylar (Modül Kitapçığı finance, "Sözleşmeler"). Satır biçimi satış ve
 * satın almanın beklediği biçimdir (sales `inbound-events.ts`, purchase `adapters/finance.ts`):
 * kaynak bağı olan her satırda `sourceType`, `sourceId`, `sourceLineId`, `qty`; satıcı
 * faturasında ek olarak iskonto sonrası `unitPrice`. Kaynak bağı olmayan satırda bu üç alan boştur.
 * İade faturası (`sale_return`, `purchase_return`) asıl satırın kaynak bağını taşır; tüketici
 * faturalanan miktarı artırmamak için `type` alanına bakmalıdır.
 */
import { defineEvent } from '@atlas/sdk'

export interface InvoicePostedLineV1 {
  readonly lineId: string
  readonly sourceModule: string
  readonly sourceType: string
  readonly sourceId: string
  readonly sourceLineId: string
  readonly variantId: string | null
  readonly description: string
  readonly qty: string
  readonly uomCode: string
  /** İskonto sonrası birim fiyat (belge para birimi, ölçek 4) */
  readonly unitPrice: string
  readonly netAmount: string
  readonly taxAmount: string
  readonly withheldAmount: string
  readonly accountRole: string
  readonly lineRef: string
}

export interface InvoicePostedV1Payload {
  readonly invoiceId: string
  readonly invoiceNo: string
  readonly direction: 'out' | 'in'
  readonly type: string
  readonly partnerId: string
  readonly invoiceDate: string
  readonly dueDate: string
  readonly currencyCode: string
  readonly rate: string
  readonly supplierInvoiceNo: string
  /** İade faturasında asıl fatura (elle açılan iadede null) */
  readonly returnOfInvoiceId: string | null
  readonly source: { readonly module: string; readonly type: string; readonly id: string } | null
  /** Yalnızca kur farkı faturasında: farkın yazıldığı cari hesabı (alıcı ya da satıcı) */
  readonly partnerRole?: 'customer' | 'supplier'
  readonly totals: {
    readonly subtotal: string
    readonly discount: string
    readonly tax: string
    readonly withholding: string
    readonly total: string
    readonly payable: string
    readonly totalLocal: string
    readonly payableLocal: string
  }
  readonly taxes: ReadonlyArray<{
    readonly taxId: string
    readonly type: string
    readonly taxCode: string
    readonly rate: string
    readonly baseAmount: string
    readonly amount: string
    readonly withholdingCode: string
    readonly withheldAmount: string
    readonly exemptionCode: string
  }>
  readonly lines: readonly InvoicePostedLineV1[]
}

export interface InvoiceCancelledV1Payload {
  readonly invoiceId: string
  readonly invoiceNo: string
  readonly direction: 'out' | 'in'
  readonly type: string
  readonly partnerId: string
  readonly reason: string
  /** Ters kaydın tarihi; alan eklenmeden önce yayımlanmış olayda boş */
  readonly date?: string
  readonly source: { readonly module: string; readonly type: string; readonly id: string } | null
}

/**
 * Taslak fatura silindi. Taslak açılırken kendi kaydını "faturalandı" yapan kaynak modül kaydı geri açar; kesinleşmiş
 * fatura silinmez, `finance.invoice-cancelled.v1` yayımlar.
 */
export interface InvoiceDraftDeletedV1Payload {
  readonly invoiceId: string
  readonly source: { readonly module: string; readonly type: string; readonly id: string } | null
}

export const InvoicePostedV1 = defineEvent<InvoicePostedV1Payload>('finance.invoice-posted.v1')
export const InvoiceCancelledV1 = defineEvent<InvoiceCancelledV1Payload>('finance.invoice-cancelled.v1')
export const InvoiceDraftDeletedV1 = defineEvent<InvoiceDraftDeletedV1Payload>('finance.invoice-draft-deleted.v1')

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
const DIRECTION = new Set(['out', 'in'])
const direction = (v: Obj) => {
  const d = text(v, 'direction')
  if (!DIRECTION.has(d)) throw new Error('direction out veya in olmalı')
  return d as 'out' | 'in'
}
function source(v: unknown) {
  if (v === null || v === undefined) return null
  const s = obj(v, 'source')
  return { module: text(s, 'module'), type: text(s, 'type'), id: text(s, 'id') }
}

export function parseInvoicePostedV1(payload: unknown): InvoicePostedV1Payload {
  const v = obj(payload, 'payload')
  if (!Array.isArray(v.lines)) throw new Error('lines dizi olmalı')
  if (!Array.isArray(v.taxes)) throw new Error('taxes dizi olmalı')
  const t = obj(v.totals, 'totals')
  return {
    invoiceId: text(v, 'invoiceId'),
    invoiceNo: text(v, 'invoiceNo'),
    direction: direction(v),
    type: text(v, 'type'),
    partnerId: text(v, 'partnerId'),
    invoiceDate: text(v, 'invoiceDate'),
    dueDate: text(v, 'dueDate'),
    currencyCode: text(v, 'currencyCode'),
    rate: text(v, 'rate'),
    supplierInvoiceNo: any(v, 'supplierInvoiceNo'),
    returnOfInvoiceId: any(v, 'returnOfInvoiceId') || null,
    source: source(v.source),
    ...(v.partnerRole === 'customer' || v.partnerRole === 'supplier' ? { partnerRole: v.partnerRole } : {}),
    totals: {
      subtotal: text(t, 'subtotal'),
      discount: text(t, 'discount'),
      tax: text(t, 'tax'),
      withholding: text(t, 'withholding'),
      total: text(t, 'total'),
      payable: text(t, 'payable'),
      totalLocal: text(t, 'totalLocal'),
      payableLocal: text(t, 'payableLocal'),
    },
    taxes: v.taxes.map((raw, i) => {
      const x = obj(raw, `taxes[${i}]`)
      return {
        taxId: text(x, 'taxId'),
        type: text(x, 'type'),
        taxCode: any(x, 'taxCode'),
        rate: text(x, 'rate'),
        baseAmount: text(x, 'baseAmount'),
        amount: text(x, 'amount'),
        withholdingCode: any(x, 'withholdingCode'),
        withheldAmount: text(x, 'withheldAmount'),
        exemptionCode: any(x, 'exemptionCode'),
      }
    }),
    lines: v.lines.map((raw, i) => {
      const x = obj(raw, `lines[${i}]`)
      return {
        lineId: text(x, 'lineId'),
        sourceModule: any(x, 'sourceModule'),
        sourceType: any(x, 'sourceType'),
        sourceId: any(x, 'sourceId'),
        sourceLineId: any(x, 'sourceLineId'),
        variantId: any(x, 'variantId') || null,
        description: any(x, 'description'),
        qty: text(x, 'qty'),
        uomCode: text(x, 'uomCode'),
        unitPrice: text(x, 'unitPrice'),
        netAmount: text(x, 'netAmount'),
        taxAmount: text(x, 'taxAmount'),
        withheldAmount: text(x, 'withheldAmount'),
        accountRole: text(x, 'accountRole'),
        lineRef: any(x, 'lineRef'),
      }
    }),
  }
}

export function parseInvoiceCancelledV1(payload: unknown): InvoiceCancelledV1Payload {
  const v = obj(payload, 'payload')
  return {
    invoiceId: text(v, 'invoiceId'),
    invoiceNo: text(v, 'invoiceNo'),
    direction: direction(v),
    type: text(v, 'type'),
    partnerId: text(v, 'partnerId'),
    reason: any(v, 'reason'),
    date: any(v, 'date'),
    source: source(v.source),
  }
}

export function parseInvoiceDraftDeletedV1(payload: unknown): InvoiceDraftDeletedV1Payload {
  const v = obj(payload, 'payload')
  return { invoiceId: text(v, 'invoiceId'), source: source(v.source) }
}
