/**
 * UBL-TR 1.2 fatura üretimi (GİB e-Fatura paketi, UBL-Invoice-2.1). Saf TypeScript: I/O yok.
 *
 * Mali mühür (`ext:UBLExtensions`) burada eklenmez; belgeyi entegratör imzalar. Öğe sırası şemanındır,
 * değiştirilmemelidir.
 */
import { Money, ratio, type Ratio } from '@atlas/kernel'
import { DOCUMENT_NO, type Profile, type UblInvoiceType } from './document.ts'
import { el, opt, toXml, type XmlNode } from './xml.ts'

export interface UblParty {
  /** VKN (10) ya da TCKN (11) */
  readonly taxId: string
  readonly name: string
  readonly taxOffice: string
  readonly street: string
  readonly district: string
  readonly city: string
  readonly postalCode: string
  readonly country: { readonly code: string; readonly name: string }
  readonly phone: string
  readonly email: string
  readonly website: string
  readonly mersisNo: string
}

export interface UblTax {
  readonly type: string
  readonly code: string
  readonly rate: Ratio
  readonly base: string
  readonly amount: string
  readonly exemption?: { readonly code: string; readonly name: string } | undefined
  readonly withholding?: UblWithholding | undefined
}
export interface UblWithholding {
  readonly code: string
  readonly name: string
  /** Tam sayı yüzde: 9/10 → 90 */
  readonly percent: number
  readonly amount: string
}

export interface UblLine {
  readonly name: string
  readonly code: string
  readonly qty: string
  readonly uomCode: string
  readonly unitPrice: string
  /** İskonto yüzdesi */
  readonly discountRate: string
  readonly discount: string
  readonly net: string
  readonly taxes: readonly UblTax[]
}

export interface UblInvoice {
  readonly profile: Profile
  readonly type: UblInvoiceType
  readonly number: string
  readonly uuid: string
  readonly issueDate: string
  readonly issueTime: string
  readonly dueDate: string
  readonly currency: string
  /** 1 birim dövizin TL karşılığı */
  readonly rate: string
  readonly notes: readonly string[]
  readonly supplier: UblParty
  readonly customer: UblParty
  /** İade edilen fatura (yalnızca IADE) */
  readonly returnOf?: { readonly number: string; readonly date: string } | undefined
  readonly dispatches: ReadonlyArray<{ readonly no: string; readonly date: string }>
  readonly lines: readonly UblLine[]
  readonly taxes: readonly UblTax[]
  readonly totals: {
    /** İskonto sonrası matrah */
    readonly net: string
    readonly discount: string
    /** Vergiler dahil */
    readonly total: string
    readonly payable: string
  }
}

const TAX_NAMES: Readonly<Record<string, string>> = {
  vat: 'KDV',
  communication: 'ÖİV',
  accommodation: 'Konaklama Vergisi',
  special_consumption: 'ÖTV',
  stamp: 'Damga Vergisi',
}

/** 1/5 → "20", 189/20000 → "0.945" */
export function percentText(rate: Ratio): string {
  const scaled = (BigInt(rate.numerator) * 1_000_000n) / BigInt(rate.denominator)
  const digits = scaled.toString().padStart(5, '0')
  return `${digits.slice(0, -4)}.${digits.slice(-4)}`.replace(/\.?0+$/, '')
}
const sum = (values: readonly string[], currency: string) =>
  values.reduce((s, v) => s.add(Money.parse(v, currency)), Money.zero(currency))

/** Gerçek kişide ad ve soyad ayrı yazılır: son sözcük soyadıdır. */
export function splitName(name: string): { first: string; family: string } {
  const words = name.trim().split(/\s+/)
  return { first: words.slice(0, -1).join(' '), family: words.at(-1) ?? '' }
}
const isPerson = (taxId: string) => taxId.length === 11

/** GİB'in zorunlu tuttuğu taraf bilgileri; `who` iletinin başında yer alır. */
export function partyIssues(who: string, p: UblParty): string[] {
  const out: string[] = []
  const need = (ok: boolean, message: string) => {
    if (!ok) out.push(`${who}: ${message}`)
  }
  need(/^\d{10,11}$/.test(p.taxId), 'VKN (10 hane) ya da TCKN (11 hane) gerekli.')
  need(p.name.trim() !== '', 'unvan gerekli.')
  if (isPerson(p.taxId) && p.name.trim()) need(splitName(p.name).first !== '', 'gerçek kişide ad ve soyad gerekli.')
  need(p.street.trim() !== '', 'adres gerekli.')
  need(p.city.trim() !== '', 'adreste il gerekli.')
  if (p.country.code === 'TR') need(p.district.trim() !== '', 'adreste ilçe gerekli.')
  return out
}

/** Şematronun fatura içeriğine koyduğu kurallar. Boş dizi: gönderilebilir. */
export function contentIssues(d: Pick<UblInvoice, 'type' | 'currency' | 'rate' | 'returnOf' | 'taxes' | 'lines'>): string[] {
  const out: string[] = []
  if (!d.lines.length) out.push('Faturada satır yok.')
  if (d.type === 'IADE' && !DOCUMENT_NO.test(d.returnOf?.number ?? ''))
    out.push('İade edilen faturanın 16 haneli e-belge numarası gerekli.')
  for (const t of d.taxes) {
    if (!t.code) out.push(`${TAX_NAMES[t.type] ?? t.type} tanımında GİB vergi kodu yok; Kurulum · Vergiler ekranından ekleyin.`)
    if (t.type === 'vat' && !t.exemption && t.rate.numerator === 0 && d.type !== 'IADE')
      out.push('KDV oranı %0 olan satırda istisna kodu seçilmeli.')
  }
  if (d.currency !== 'TRY' && !/^\d+(?:\.\d{1,6})?$/.test(d.rate)) out.push('Faturanın kuru en çok 6 ondalıklı olmalı.')
  // Vergisiz satırda KDV dökümü oluşmaz; GİB sıfır KDV için gerekçe ister.
  if (d.type !== 'IADE' && d.lines.some((l) => !l.taxes.some((t) => t.type === 'vat')))
    out.push('KDV seçilmemiş satır var; KDV ya da istisna kodu seçin.')
  return [...new Set(out)]
}

export function buildInvoiceXml(d: UblInvoice): string {
  const amount = (name: string, value: string) => el(name, value, { currencyID: d.currency })
  const id = (value: string) => el('cbc:ID', value, { schemeID: isPerson(value) ? 'TCKN' : 'VKN' })

  const address = (p: UblParty) =>
    el('cac:PostalAddress', [
      el('cbc:StreetName', p.street),
      el('cbc:CitySubdivisionName', p.district || p.city),
      el('cbc:CityName', p.city),
      opt('cbc:PostalZone', p.postalCode),
      el('cac:Country', [el('cbc:IdentificationCode', p.country.code), el('cbc:Name', p.country.name)]),
    ])

  const party = (wrapper: string, p: UblParty) => {
    const person = isPerson(p.taxId) ? splitName(p.name) : undefined
    return el(wrapper, [
      el('cac:Party', [
        opt('cbc:WebsiteURI', p.website),
        el('cac:PartyIdentification', [id(p.taxId)]),
        p.mersisNo ? el('cac:PartyIdentification', [el('cbc:ID', p.mersisNo, { schemeID: 'MERSISNO' })]) : undefined,
        person ? undefined : el('cac:PartyName', [el('cbc:Name', p.name)]),
        address(p),
        p.taxOffice ? el('cac:PartyTaxScheme', [el('cac:TaxScheme', [el('cbc:Name', p.taxOffice)])]) : undefined,
        p.phone || p.email
          ? el('cac:Contact', [opt('cbc:Telephone', p.phone), opt('cbc:ElectronicMail', p.email)])
          : undefined,
        person
          ? el('cac:Person', [el('cbc:FirstName', person.first), el('cbc:FamilyName', person.family)])
          : undefined,
      ]),
    ])
  }

  /** GİB örneklerinde `TaxTotal/TaxAmount`, tevkif edilen KDV düşülmüş vergidir; alt dökümde tam tutar yazar. */
  const taxTotal = (taxes: readonly UblTax[]) => {
    const withheld = taxes.flatMap((t) => (t.withholding ? [t.withholding.amount] : []))
    const net = sum(taxes.map((t) => t.amount), d.currency).subtract(sum(withheld, d.currency))
    return el('cac:TaxTotal', [
      amount('cbc:TaxAmount', net.toDecimalString()),
      ...taxes.map((t, i) =>
        el('cac:TaxSubtotal', [
          amount('cbc:TaxableAmount', t.base),
          amount('cbc:TaxAmount', t.amount),
          el('cbc:CalculationSequenceNumeric', String(i + 1)),
          el('cbc:Percent', t.exemption ? '0' : percentText(t.rate)),
          el('cac:TaxCategory', [
            opt('cbc:TaxExemptionReasonCode', t.exemption?.code ?? ''),
            opt('cbc:TaxExemptionReason', t.exemption?.name ?? ''),
            el('cac:TaxScheme', [el('cbc:Name', TAX_NAMES[t.type] ?? t.type), el('cbc:TaxTypeCode', t.code)]),
          ]),
        ])
      ),
    ])
  }
  const withholdingTotal = (taxes: readonly UblTax[]) => {
    const parts = taxes.filter((t) => t.withholding)
    if (!parts.length) return undefined
    return el('cac:WithholdingTaxTotal', [
      amount('cbc:TaxAmount', sum(parts.map((t) => t.withholding!.amount), d.currency).toDecimalString()),
      ...parts.map((t, i) =>
        el('cac:TaxSubtotal', [
          amount('cbc:TaxableAmount', t.amount),
          amount('cbc:TaxAmount', t.withholding!.amount),
          el('cbc:CalculationSequenceNumeric', String(i + 1)),
          el('cbc:Percent', String(t.withholding!.percent)),
          el('cac:TaxCategory', [
            el('cac:TaxScheme', [el('cbc:Name', t.withholding!.name), el('cbc:TaxTypeCode', t.withholding!.code)]),
          ]),
        ])
      ),
    ])
  }

  const hasDiscount = (v: string) => /[1-9]/.test(v)
  const gross = (net: string, discount: string) =>
    Money.parse(net, d.currency).add(Money.parse(discount, d.currency)).toDecimalString()

  const line = (l: UblLine, i: number): XmlNode =>
    el('cac:InvoiceLine', [
      el('cbc:ID', String(i + 1)),
      el('cbc:InvoicedQuantity', l.qty, { unitCode: l.uomCode }),
      amount('cbc:LineExtensionAmount', l.net),
      hasDiscount(l.discount)
        ? el('cac:AllowanceCharge', [
            el('cbc:ChargeIndicator', 'false'),
            el('cbc:MultiplierFactorNumeric', percentText(ratio(Math.round(Number(l.discountRate) * 100), 1_000_000))),
            amount('cbc:Amount', l.discount),
            amount('cbc:BaseAmount', gross(l.net, l.discount)),
          ])
        : undefined,
      l.taxes.length ? taxTotal(l.taxes) : undefined,
      withholdingTotal(l.taxes),
      el('cac:Item', [
        el('cbc:Name', l.name),
        l.code ? el('cac:SellersItemIdentification', [el('cbc:ID', l.code)]) : undefined,
      ]),
      el('cac:Price', [amount('cbc:PriceAmount', l.unitPrice)]),
    ])

  const root = el(
    'Invoice',
    [
      el('cbc:UBLVersionID', '2.1'),
      el('cbc:CustomizationID', 'TR1.2'),
      el('cbc:ProfileID', d.profile),
      el('cbc:ID', d.number),
      el('cbc:CopyIndicator', 'false'),
      el('cbc:UUID', d.uuid),
      el('cbc:IssueDate', d.issueDate),
      el('cbc:IssueTime', d.issueTime),
      el('cbc:InvoiceTypeCode', d.type),
      ...d.notes.map((n) => opt('cbc:Note', n.trim())),
      el('cbc:DocumentCurrencyCode', d.currency),
      el('cbc:LineCountNumeric', String(d.lines.length)),
      d.returnOf
        ? el('cac:BillingReference', [
            el('cac:InvoiceDocumentReference', [
              el('cbc:ID', d.returnOf.number),
              el('cbc:IssueDate', d.returnOf.date),
              el('cbc:DocumentTypeCode', 'IADE'),
              el('cbc:DocumentType', 'İade Edilen Fatura'),
            ]),
          ])
        : undefined,
      ...d.dispatches.map((x) =>
        el('cac:DespatchDocumentReference', [el('cbc:ID', x.no), el('cbc:IssueDate', x.date)])
      ),
      el('cac:Signature', [
        el('cbc:ID', d.supplier.taxId, { schemeID: 'VKN_TCKN' }),
        el('cac:SignatoryParty', [el('cac:PartyIdentification', [id(d.supplier.taxId)]), address(d.supplier)]),
        el('cac:DigitalSignatureAttachment', [
          el('cac:ExternalReference', [el('cbc:URI', `#Signature_${d.number}`)]),
        ]),
      ]),
      party('cac:AccountingSupplierParty', d.supplier),
      party('cac:AccountingCustomerParty', d.customer),
      el('cac:PaymentMeans', [el('cbc:PaymentMeansCode', '1'), el('cbc:PaymentDueDate', d.dueDate)]),
      hasDiscount(d.totals.discount)
        ? el('cac:AllowanceCharge', [el('cbc:ChargeIndicator', 'false'), amount('cbc:Amount', d.totals.discount)])
        : undefined,
      d.currency !== 'TRY'
        ? el('cac:PricingExchangeRate', [
            el('cbc:SourceCurrencyCode', d.currency),
            el('cbc:TargetCurrencyCode', 'TRY'),
            el('cbc:CalculationRate', d.rate),
            el('cbc:Date', d.issueDate),
          ])
        : undefined,
      taxTotal(d.taxes),
      withholdingTotal(d.taxes),
      el('cac:LegalMonetaryTotal', [
        amount('cbc:LineExtensionAmount', gross(d.totals.net, d.totals.discount)),
        amount('cbc:TaxExclusiveAmount', d.totals.net),
        amount('cbc:TaxInclusiveAmount', d.totals.total),
        amount('cbc:AllowanceTotalAmount', d.totals.discount),
        amount('cbc:PayableAmount', d.totals.payable),
      ]),
      ...d.lines.map(line),
    ],
    {
      xmlns: 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',
      'xmlns:cac': 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
      'xmlns:cbc': 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
    }
  )
  return toXml(root)
}
