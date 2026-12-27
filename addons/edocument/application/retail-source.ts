/** Perakende satışın e-belge kaynağı: finans faturasıyla aynı biçime çevrilir, UBL-TR üretimi tek yoldan geçer. */
import { Money, ratio, sourceText } from '@atlas/kernel'
import type { RetailEArchiveInput } from '../contracts/index.ts'
import { ANONYMOUS_NAME, ANONYMOUS_TCKN } from '../domain/document.ts'
import type { EDocumentDeps } from './deps.ts'
import type { DocumentSource } from './plan.ts'
import type { Receiver, SourceInvoice } from './ports/sources.ts'
import type { DocumentRow } from './rows.ts'

/** GİB vergi kodu: KDV */
const VAT_CODE = '0015'
const CURRENCY = 'TRY'
const sum = (values: readonly string[]) =>
  values.reduce((total, v) => total.add(Money.parse(v, CURRENCY)), Money.parse('0', CURRENCY)).toDecimalString()

export function retailReceiver(input: RetailEArchiveInput, sender: { city: string; district: string }): Receiver {
  const b = input.buyer
  return {
    id: input.partnerId,
    name: b?.name ?? ANONYMOUS_NAME,
    taxId: b?.taxId ?? ANONYMOUS_TCKN,
    countryCode: 'TR',
    countryName: sourceText('Türkiye'),
    taxOffice: b?.taxOffice ?? '',
    // Nihai tüketicinin adresi alınmaz; şemanın istediği il ve ilçe satıcınınkidir.
    street: b?.street ?? sender.city,
    district: b?.district ?? sender.district,
    city: b?.city ?? sender.city,
    postalCode: '',
    phone: '',
    email: b?.email ?? '',
    website: '',
    mersisNo: '',
  }
}

export function retailInvoice(input: RetailEArchiveInput, number = ''): SourceInvoice {
  const taxId = (rate: string) => `vat-${rate}`
  const total = sum(input.lines.flatMap((l) => [l.net, l.taxAmount]))
  return {
    id: input.source.id,
    number,
    type: 'retail',
    status: 'posted',
    partnerId: input.partnerId,
    invoiceDate: input.issueDate,
    dueDate: input.issueDate,
    currencyCode: CURRENCY,
    rate: '1',
    notes: input.notes ?? '',
    edocumentPolicy: 'auto',
    dispatchRefs: [],
    returnOf: null,
    totals: {
      subtotal: sum(input.lines.map((l) => l.net)),
      discount: sum(input.lines.map((l) => l.discount ?? '0')),
      total,
      payable: total,
    },
    lines: input.lines.map((l) => ({
      variantCode: l.code,
      description: l.name,
      qty: l.qty,
      uomCode: l.uomCode,
      unitPrice: l.unitPrice,
      discountRate: l.discountRate ?? '0',
      discountAmount: l.discount ?? '0.00',
      netAmount: l.net,
      withheldAmount: '0.00',
      taxIds: [taxId(l.taxRate)],
      withholdingCode: '',
      exemptionCode: '',
      taxAmount: l.taxAmount,
    })),
    taxes: [...new Set(input.lines.map((l) => l.taxRate))].map((rate) => {
      const own = input.lines.filter((l) => l.taxRate === rate)
      return {
        taxId: taxId(rate),
        type: 'vat',
        taxCode: VAT_CODE,
        rate,
        baseAmount: sum(own.map((l) => l.net)),
        amount: sum(own.map((l) => l.taxAmount)),
        withholdingCode: '',
        withheldAmount: '0.00',
        exemptionCode: '',
      }
    }),
  }
}

/** "1/5" ya da "0/1" */
export const RATE = /^\d{1,6}\/[1-9]\d{0,6}$/
export const toRatio = (text: string) => {
  const [n, d] = text.split('/').map(Number)
  return ratio(n!, d!)
}

export async function retailSource(deps: EDocumentDeps, d: DocumentRow): Promise<(DocumentSource & { valid: boolean }) | undefined> {
  const row = await deps.t.retailSales.findOne({ id: d.id })
  if (!row) return undefined
  const input = JSON.parse(row.payload) as RetailEArchiveInput
  const s = await deps.t.settings.findOne({})
  return {
    invoice: retailInvoice(input, d.document_no),
    receiver: retailReceiver(input, { city: s?.sender_city ?? '', district: s?.sender_district ?? '' }),
    valid: row.cancelled !== 1,
  }
}
