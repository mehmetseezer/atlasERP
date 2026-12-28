/**
 * Faturadan hangi e-belgenin çıkacağı (iş kuralları 1–3) ve UBL-TR verisinin toplanması. Mükellef durumu yalnızca
 * önbellekten okunur; ağ çağrısı yapılmaz.
 */
import { Money, ratio, type Ratio, __, sourceText } from '@atlas/kernel'
import type { DocumentFixDto, InvoiceKindDto, InvoicePlanDto } from '../contracts/index.ts'
import {
  DOCUMENT_NO,
  FOREIGN_VKN,
  ISSUED_TYPES,
  chooseKind,
  chooseProfile,
  invoiceTypeOf,
  isActiveOn,
  type Profile,
  type UblInvoiceType,
} from '../domain/document.ts'
import { contentIssues, partyIssues, type UblInvoice, type UblLine, type UblParty, type UblTax } from '../domain/ubl.ts'
import { today, type EDocumentDeps } from './deps.ts'
import type { Receiver, SourceInvoice } from './ports/sources.ts'
import type { DocumentRow } from './rows.ts'
import { loadSettings, senderIssues, senderParty } from './settings.ts'

export type Plan =
  | { outcome: 'none' }
  | { outcome: 'unsupported'; reason: string }
  | { outcome: 'blocked'; issues: string[]; taxpayerToCheck: string }
  | {
      outcome: 'document'
      kind: InvoiceKindDto
      profile: Profile
      invoiceType: UblInvoiceType
      receiver: UblParty
      receiverAlias: string
      deliveryMethod: 'electronic' | 'paper'
    }

/** Ekranda gösterilen plan: alıcının VKN'si ve posta kutusu taşınmaz */
export const planDto = (p: Plan): InvoicePlanDto =>
  p.outcome === 'document' ? { outcome: p.outcome, kind: p.kind, profile: p.profile, invoiceType: p.invoiceType } : p

const parseRate = (text: string): Ratio => {
  const [n, d] = text.split('/').map(Number)
  return ratio(n ?? 0, d || 1)
}

export function receiverParty(r: Receiver): UblParty {
  return {
    ...r,
    taxId: r.countryCode === 'TR' ? r.taxId : FOREIGN_VKN,
    country: { code: r.countryCode, name: r.countryName },
  }
}

interface Content {
  readonly taxes: UblTax[]
  readonly lines: UblLine[]
  readonly returnOf: { number: string; date: string } | undefined
}

async function contentOf(deps: EDocumentDeps, inv: SourceInvoice): Promise<Content> {
  const [exemptions, withholdings, returnOf] = await Promise.all([
    deps.refs.exemptions(),
    deps.refs.withholdings(),
    inv.type === 'purchase_return' && inv.returnOf ? deps.invoices.supplierReference(inv.returnOf.id) : undefined,
  ])
  const exemption = (code: string) => (code ? { code, name: exemptions.get(code) ?? code } : undefined)
  const withholding = (code: string, amount: string) =>
    code ? { code, name: withholdings.get(code)?.name ?? code, percent: withholdings.get(code)?.percent ?? 0, amount } : undefined
  const definitions = new Map(inv.taxes.map((t) => [t.taxId, t]))
  return {
    returnOf,
    taxes: inv.taxes.map((t) => ({
      type: t.type,
      code: t.taxCode,
      rate: parseRate(t.rate),
      base: t.baseAmount,
      amount: t.amount,
      exemption: exemption(t.exemptionCode),
      withholding: withholding(t.withholdingCode, t.withheldAmount),
    })),
    lines: inv.lines.map((l) => ({
      name: l.description,
      code: l.variantCode,
      qty: l.qty,
      uomCode: l.uomCode,
      unitPrice: l.unitPrice,
      discountRate: l.discountRate,
      discount: l.discountAmount,
      net: l.netAmount,
      taxes: l.taxIds.flatMap((id) => {
        const t = definitions.get(id)
        if (!t) return []
        const rate = parseRate(t.rate)
        const free = t.type === 'vat' && l.exemptionCode !== ''
        // finance ile aynı hesap: her vergi satır matrahı üzerinden, satırda yuvarlanır.
        const amount =
          l.taxAmount !== undefined
            ? Money.parse(l.taxAmount, inv.currencyCode)
            : Money.parse(free ? '0' : l.netAmount, inv.currencyCode).multiply(rate, 'half-up')
        return {
          type: t.type,
          code: t.taxCode,
          rate,
          base: l.netAmount,
          amount: amount.toDecimalString(),
          exemption: free ? exemption(l.exemptionCode) : undefined,
          withholding: t.type === 'vat' && !free ? withholding(l.withholdingCode, l.withheldAmount) : undefined,
        }
      }),
    })),
  }
}

export async function planInvoice(deps: EDocumentDeps, ctx: { now(): Date }, inv: SourceInvoice): Promise<Plan> {
  const s = await loadSettings(deps)
  const use = {
    efatura: isActiveOn(s.efaturaSince, inv.invoiceDate),
    earsiv: isActiveOn(s.earsivSince, inv.invoiceDate),
  }
  if ((!use.efatura && !use.earsiv) || !ISSUED_TYPES.has(inv.type) || inv.edocumentPolicy === 'skip')
    return { outcome: 'none' }

  const type = invoiceTypeOf({ isReturn: inv.type === 'purchase_return', taxes: inv.taxes })
  if ('unsupported' in type) return { outcome: 'unsupported', reason: `${type.unsupported}.` }
  const receiver = await deps.receivers.get(inv.partnerId)
  if (!receiver) return { outcome: 'blocked', issues: [__('Alıcı carisi bulunamadı.')], taxpayerToCheck: '' }
  const party = receiverParty(receiver)
  const content = await contentOf(deps, inv)
  // İade, asıl e-faturanın numarasını taşımak zorundadır; kâğıt faturanın iadesi e-belge olamaz.
  if (inv.type === 'purchase_return' && !DOCUMENT_NO.test(content.returnOf?.number ?? ''))
    return {
      outcome: 'unsupported',
      reason: sourceText('İade edilen alış faturasında satıcının 16 haneli e-belge numarası yok; iade e-belgeye çevrilmiyor.'),
    }

  let isUser = false
  let alias = ''
  let preference: DocumentRow['profile'] | '' = ''
  let taxpayerToCheck = ''
  const issues: string[] = []
  if (use.efatura && receiver.countryCode === 'TR' && /^\d{10,11}$/.test(party.taxId)) {
    const t = await deps.t.taxpayers.findOne({ vkn: party.taxId })
    if (!t?.checked_at) {
      taxpayerToCheck = receiver.id
      issues.push(__('Alıcının e-Fatura kullanıcısı olup olmadığı henüz sorgulanmadı; mükellef sorgusu bitince yeniden deneyin.'))
    } else {
      isUser = t.is_efatura === 1 && (!t.efatura_since || t.efatura_since <= inv.invoiceDate)
      alias = (JSON.parse(t.aliases) as string[])[0] ?? ''
      preference = t.profile
    }
  }
  const kind = chooseKind(use, isUser)
  if (!kind && !taxpayerToCheck) return { outcome: 'none' }

  if (inv.invoiceDate > today(ctx)) issues.push(__('e-Belge ileri tarihli düzenlenemez.'))
  issues.push(...partyIssues(__('Alıcı'), party))
  if ('issue' in type) issues.push(type.issue)
  else issues.push(...contentIssues({ type: type.type, currency: inv.currencyCode, rate: inv.rate, ...content }))
  if (issues.length || !kind || 'issue' in type) return { outcome: 'blocked', issues, taxpayerToCheck }
  return {
    outcome: 'document',
    kind,
    profile: chooseProfile(kind, type.type, preference as '' | 'TEMELFATURA' | 'TICARIFATURA', s.defaultProfile),
    invoiceType: type.type,
    receiver: party,
    receiverAlias: kind === 'efatura' ? alias : '',
    deliveryMethod: kind === 'earsiv' ? s.earsivDelivery : 'electronic',
  }
}

export const inArea = (area: DocumentFixDto['area'], issues: readonly string[]): DocumentFixDto[] => issues.map((text) => ({ area, text }))

/** Belgenin kaynağı: finans faturası ya da perakende satış; perakendede alıcı carinin kartından değil fişten gelir. */
export interface DocumentSource {
  readonly invoice: SourceInvoice
  readonly receiver?: Receiver
}

/** Kesinleşmiş faturanın UBL-TR verisi; `fixes` doluysa belge gönderilemez. */
export async function documentContent(
  deps: EDocumentDeps,
  doc: DocumentRow,
  { invoice: inv, receiver: given }: DocumentSource
): Promise<{ data: UblInvoice; fixes: DocumentFixDto[] }> {
  const [supplier, receiver, content] = await Promise.all([
    loadSettings(deps).then((s) => senderParty(deps, s)),
    given ?? deps.receivers.get(inv.partnerId),
    contentOf(deps, inv),
  ])
  if (!receiver) throw new Error(`cari bulunamadı: ${inv.partnerId}`)
  const customer = receiverParty(receiver)
  const data: UblInvoice = {
    profile: doc.profile,
    type: doc.invoice_type as UblInvoiceType,
    number: doc.document_no,
    uuid: doc.uuid,
    issueDate: doc.issue_date,
    issueTime: doc.issue_time,
    dueDate: inv.dueDate,
    currency: inv.currencyCode,
    rate: inv.rate,
    notes: inv.notes.split(/\r?\n/).filter((n) => n.trim()),
    supplier,
    customer,
    returnOf: doc.invoice_type === 'IADE' ? content.returnOf : undefined,
    dispatches: inv.dispatchRefs,
    lines: content.lines,
    taxes: content.taxes,
    totals: { net: inv.totals.subtotal, discount: inv.totals.discount, total: inv.totals.total, payable: inv.totals.payable },
  }
  return {
    data,
    fixes: [
      ...inArea('company', senderIssues(supplier)),
      // Perakende fişinin alıcısı cari kartından değil fişten gelir.
      ...inArea(given ? 'source' : 'receiver', partyIssues(__('Alıcı'), customer)),
      ...inArea('source', contentIssues(data)),
    ],
  }
}
