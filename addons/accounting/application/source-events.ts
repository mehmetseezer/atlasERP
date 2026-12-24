/** Dinlenen finans olaylarının ortak biçimi: hangi belge, hangi tarih, fiş mi ters fiş mi. */
import type { FinanceDocument } from './ports/finance-events.ts'
import type { DraftLine } from '../domain/posting.ts'
import { cashEntryLines, invoiceLines, isInvoiceType, paymentLines } from '../domain/posting.ts'
import type { EntryType } from '../domain/entry.ts'
import type { PartnerRef, ProductRef } from './ports/catalog.ts'

const INVOICE_LABEL = {
  sale: 'Satış faturası',
  purchase: 'Alış faturası',
  sale_return: 'Satış iade faturası',
  purchase_return: 'Alış iade faturası',
} as const

export interface EntryDraft {
  readonly type: EntryType
  readonly title: string
  readonly currencyCode: string
  readonly rate: string
  readonly documentType: 'invoice' | 'receipt' | 'other'
  readonly documentNo: string
  readonly lines: readonly DraftLine[]
}

type Posted = Extract<FinanceDocument, { kind: 'invoice' | 'payment' | 'cash_entry' }>

/** `partner`: belgenin carisi; kasa fişi ve virmanda yoktur. `products`: fatura satırlarındaki ürünler. */
export function draftOf(
  doc: Posted,
  partner: PartnerRef | undefined,
  products: ReadonlyMap<string, ProductRef>
): EntryDraft {
  if (doc.kind === 'invoice') {
    const p = doc.payload
    if (!isInvoiceType(p.type)) throw new Error(`bilinmeyen fatura türü: ${p.type}`)
    return {
      type: 'general',
      title: `${INVOICE_LABEL[p.type]} ${p.invoiceNo}`,
      currencyCode: p.currencyCode,
      rate: p.rate,
      documentType: 'invoice',
      // Bize gelen faturada defterde karşı tarafın belge numarası görünür.
      documentNo: p.supplierInvoiceNo || p.invoiceNo,
      lines: invoiceLines(
        {
          ...p,
          type: p.type,
          // Finans ürünlü satırı ticari mal sayar; hizmet türündeki ürün stok hesabına yazılmaz.
          lines: p.lines.map((l) =>
            l.accountRole === 'goods' && l.variantId && products.get(l.variantId)?.isService
              ? { ...l, accountRole: 'service' }
              : l
          ),
        },
        !!partner && partner.countryCode !== 'TR'
      ),
    }
  }
  if (doc.kind === 'payment') {
    const p = doc.payload
    const incoming = p.direction === 'in'
    return {
      type: p.method !== 'cash' ? 'general' : incoming ? 'receipt' : 'payment',
      title: `${incoming ? 'Tahsilat' : 'Ödeme'} ${p.paymentNo}`,
      currencyCode: p.currencyCode,
      rate: p.rate,
      documentType: 'receipt',
      documentNo: p.paymentNo,
      lines: paymentLines(p, partner?.roles ?? []),
    }
  }
  const p = doc.payload
  const label = p.type === 'transfer' ? 'Virman' : `${p.cashboxId ? 'Kasa' : 'Banka'} ${p.type === 'in' ? 'girişi' : 'çıkışı'}`
  return {
    type: p.type === 'transfer' || !p.cashboxId ? 'general' : p.type === 'in' ? 'receipt' : 'payment',
    title: `${label} ${p.entryNo}${p.description ? `: ${p.description}` : ''}`,
    currencyCode: p.currencyCode,
    rate: p.rate,
    documentType: 'other',
    documentNo: p.entryNo,
    lines: cashEntryLines({
      ...p,
      bankAccountType: p.bankAccountType ?? '',
      targetBankAccountType: p.targetBankAccountType ?? '',
    }),
  }
}
