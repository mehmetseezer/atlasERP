/** Kaynak belgenin fiş taslağı: başlık, belge bilgisi ve satırlar. */
import type { SourceEventDocument } from './ports/source-documents.ts'
import type { DraftLine } from '../domain/posting.ts'
import { cashEntryLines, instrumentLines, invoiceLines, isInvoiceType, paymentLines, payrollLines } from '../domain/posting.ts'
import { LOCAL_CURRENCY, type EntryType } from '../domain/entry.ts'
import type { PartnerRef, ProductRef } from './ports/catalog.ts'
import type { CostCenterRow } from './rows.ts'

const INVOICE_LABEL = {
  sale: 'Satış faturası',
  purchase: 'Alış faturası',
  sale_return: 'Satış iade faturası',
  purchase_return: 'Alış iade faturası',
} as const

const SLIP_LABEL: Record<string, string> = {
  receive: 'giriş',
  issue: 'veriş',
  endorse: 'ciro',
  to_collection: 'tahsile verme',
  to_guarantee: 'teminata verme',
  collected: 'tahsil',
  bounced: 'karşılıksız',
  return: 'iade',
  to_portfolio: 'portföye alma',
}

export interface EntryDraft {
  readonly type: EntryType
  readonly title: string
  readonly currencyCode: string
  readonly rate: string
  readonly documentType: 'invoice' | 'receipt' | 'check' | 'voucher' | 'other'
  readonly documentNo: string
  readonly lines: readonly DraftLine[]
}

export type PostedDocument = Exclude<SourceEventDocument, { kind: 'cancelled' }>

/** Belgenin carileri; çek/senet bordrosunda birden çok olabilir, kasa fişi, virman ve bordroda yoktur. */
export function partnersOf(doc: PostedDocument): string[] {
  if (doc.kind === 'cash_entry' || doc.kind === 'payroll') return []
  if (doc.kind !== 'instrument_slip') return [doc.payload.partnerId]
  return [...new Set(doc.payload.instruments.flatMap((i) => [i.partnerId, ...(i.endorsedToPartnerId ? [i.endorsedToPartnerId] : [])]))]
}

/**
 * `partner`: belgenin tek carisi; bordroda ve kasa fişinde yoktur. `partners`: belgede geçen bütün cariler.
 * `products`: fatura satırlarındaki ürünler. `centers`: bordrodaki masraf merkezleri, koduyla.
 */
export function draftOf(
  doc: PostedDocument,
  partner: PartnerRef | undefined,
  products: ReadonlyMap<string, ProductRef>,
  partners: ReadonlyMap<string, PartnerRef>,
  centers: ReadonlyMap<string, CostCenterRow>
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
  if (doc.kind === 'instrument_slip') {
    const p = doc.payload
    const cash = p.type === 'collected' && p.cashboxId
    const action = p.type === 'collected' && p.direction === 'issued' ? 'ödeme' : (SLIP_LABEL[p.type] ?? p.type)
    return {
      type: !cash ? 'general' : p.direction === 'received' ? 'receipt' : 'payment',
      title: `${p.kind === 'cheque' ? 'Çek' : 'Senet'} ${action} bordrosu ${p.slipNo}`,
      currencyCode: p.currencyCode,
      // Kur evrak başınadır; satırlar kendi kurunu ve yerel tutarını taşır.
      rate: p.instruments[0]!.rate,
      documentType: p.kind === 'cheque' ? 'check' : 'voucher',
      documentNo: p.slipNo,
      lines: instrumentLines(p, (id) => partners.get(id)?.roles ?? []),
    }
  }
  if (doc.kind === 'payroll') {
    const p = doc.payload
    return {
      type: 'general',
      title: `Ücret bordrosu ${p.month} · ${p.number}`,
      currencyCode: LOCAL_CURRENCY,
      rate: '1',
      documentType: 'other',
      documentNo: p.number,
      lines: payrollLines(p, (code) => centers.get(code)),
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
