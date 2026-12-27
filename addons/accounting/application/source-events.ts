// i18n:off — fiş açıklaması defter dilinde (Türkçe) kalır
/** Kaynak belgenin fiş taslağı: başlık, belge bilgisi ve satırlar. */
import type { SourceEventDocument } from './ports/source-documents.ts'
import type { DraftLine } from '../domain/posting.ts'
import {
  cashEntryLines,
  depreciationLines,
  disposalLines,
  revaluationLines,
  fxDifferenceLines,
  fxRevaluationLines,
  expenseLines,
  instrumentLines,
  invoiceLines,
  isInvoiceType,
  paymentLines,
  payrollLines,
  stockLines,
  severanceProvisionLines,
  terminationLines,
} from '../domain/posting.ts'
import { LOCAL_CURRENCY, type EntryType } from '../domain/entry.ts'
import type { PartnerRef, ProductRef } from './ports/catalog.ts'
import type { CostCenterRow } from './rows.ts'

const INVOICE_LABEL = {
  sale: 'Satış faturası',
  purchase: 'Alış faturası',
  sale_return: 'Satış iade faturası',
  purchase_return: 'Alış iade faturası',
  freelance: 'Serbest meslek makbuzu',
  expense_slip: 'Gider pusulası',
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

const DISPOSAL_LABEL: Record<string, string> = { sale: 'Sabit kıymet satışı', scrap: 'Sabit kıymet hurda', loss: 'Sabit kıymet kaybı' }
const STOCK_LABEL = { stock_transfer: 'Stok hareketi', stock_count: 'Sayım farkı', stock_move: 'Fire ve hurda' } as const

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

/** Belgedeki ürünler: stok ve gider hesabı ürün kategorisine göre değişebilir. */
export const variantsOf = (doc: PostedDocument): string[] =>
  doc.kind === 'invoice'
    ? doc.payload.lines.flatMap((l) => (l.variantId ? [l.variantId] : []))
    : doc.kind === 'stock'
      ? doc.payload.entries.map((e) => e.variantId)
      : []

/** Belgede koduyla geçen masraf merkezleri */
export function centerCodesOf(doc: PostedDocument): string[] {
  if (doc.kind === 'payroll' || doc.kind === 'severance_provision') return doc.payload.costCenters.map((c) => c.costCenter)
  if (doc.kind === 'termination') return [doc.payload.costCenter ?? '']
  if (doc.kind === 'expense') return [doc.payload.costCenter]
  if (doc.kind === 'depreciation') return doc.payload.lines.map((l) => l.costCenter)
  return []
}

const WITHOUT_PARTNER = ['cash_entry', 'payroll', 'termination', 'severance_provision', 'stock', 'depreciation', 'disposal', 'revaluation', 'expense'] as const
const hasNoPartner = (doc: PostedDocument): doc is Extract<PostedDocument, { kind: (typeof WITHOUT_PARTNER)[number] }> =>
  (WITHOUT_PARTNER as readonly string[]).includes(doc.kind)

/** Belgenin carileri; çek/senet bordrosunda birden çok olabilir. */
export function partnersOf(doc: PostedDocument): string[] {
  if (hasNoPartner(doc)) return []
  if (doc.kind === 'fx_revaluation')
    return [...new Set(doc.payload.lines.flatMap((l) => (l.kind === 'customer' || l.kind === 'supplier' ? [l.refId] : [])))]
  if (doc.kind !== 'instrument_slip') return [doc.payload.partnerId]
  return [...new Set(doc.payload.instruments.flatMap((i) => [i.partnerId, ...(i.endorsedToPartnerId ? [i.endorsedToPartnerId] : [])]))]
}

/**
 * `partner`: belgenin tek carisi; bordroda ve kasa fişinde yoktur. `partners`: belgede geçen bütün cariler.
 * `products`: belgedeki ürünler. `centers`: belgedeki masraf merkezleri, koduyla.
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
  if (doc.kind === 'fx_difference') {
    const p = doc.payload
    return {
      type: 'general',
      title: `Kur farkı ${p.differenceNo}: ${p.description}`,
      currencyCode: p.currencyCode,
      rate: '1',
      documentType: 'other',
      documentNo: p.differenceNo,
      lines: fxDifferenceLines(p),
    }
  }
  if (doc.kind === 'fx_revaluation') {
    const p = doc.payload
    return {
      type: 'general',
      title: `${p.currencyCode} kur değerlemesi ${p.revaluationNo}${p.reversal ? ' geri alma' : ''}`,
      currencyCode: p.currencyCode,
      rate: p.rate,
      documentType: 'other',
      documentNo: p.revaluationNo,
      lines: fxRevaluationLines(p),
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
  const local = { type: 'general', currencyCode: LOCAL_CURRENCY, rate: '1', documentType: 'other', documentNo: doc.source.no } as const
  const titled = (label: string) => `${label} ${doc.source.no}`.trim()
  if (doc.kind === 'termination')
    return { ...local, title: titled('Çıkış hesabı'), lines: terminationLines(doc.payload, (code) => centers.get(code)) }
  if (doc.kind === 'severance_provision')
    return { ...local, title: titled(`Kıdem tazminatı karşılığı ${doc.payload.month} ·`), lines: severanceProvisionLines(doc.payload, (code) => centers.get(code)) }
  if (doc.kind === 'stock') {
    const { adjusts } = doc.payload
    const label = adjusts === 'landed' ? 'Alış masrafı dağıtımı' : adjusts ? 'Stok maliyet düzeltmesi' : STOCK_LABEL[doc.source.type as keyof typeof STOCK_LABEL]
    return { ...local, title: titled(label), lines: stockLines(doc.payload) }
  }
  if (doc.kind === 'depreciation')
    return {
      ...local,
      title: titled(`Amortisman ${doc.payload.period} ·`),
      lines: depreciationLines(doc.payload, (code) => centers.get(code)),
    }
  if (doc.kind === 'revaluation')
    return { ...local, title: titled(`Yeniden değerleme %${doc.payload.rate.replace('.', ',')} ·`), lines: revaluationLines(doc.payload) }
  if (doc.kind === 'disposal')
    return { ...local, title: titled(DISPOSAL_LABEL[doc.payload.kind] ?? 'Elden çıkarma'), lines: disposalLines(doc.payload) }
  if (doc.kind === 'expense')
    return { ...local, title: titled('Personel masrafı'), lines: expenseLines(doc.payload, (code) => centers.get(code)) }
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
