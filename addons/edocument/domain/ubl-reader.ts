// i18n:off — UBL öğe adları; belge kaynak dilde okunur
/**
 * UBL-TR fatura ve sevk irsaliyesinin okunması: gelen kutusu, önizleme ve PDF aynı modeli kullanır. Saf TypeScript:
 * I/O yok. Tutarlar belgede yazdığı gibi kalır; burada hesap yapılmaz.
 */
import { at, childrenOf, readXml, textAt, XmlReadError, type XmlElement } from './xml-reader.ts'

export interface ReadParty {
  /** VKN ya da TCKN */
  readonly taxId: string
  readonly name: string
  readonly taxOffice: string
  readonly street: string
  readonly district: string
  readonly city: string
  readonly postalCode: string
  readonly country: string
  readonly phone: string
  readonly email: string
}
export interface ReadReference {
  readonly no: string
  readonly date: string
}
export interface ReadTax {
  /** GİB vergi kodu: "0015" KDV */
  readonly code: string
  readonly name: string
  readonly percent: string
  readonly base: string
  readonly amount: string
  readonly exemptionCode: string
  readonly exemption: string
}
export interface ReadLine {
  /** Belgedeki satır no */
  readonly no: string
  readonly name: string
  readonly description: string
  readonly sellerCode: string
  readonly buyerCode: string
  readonly barcode: string
  readonly qty: string
  readonly uomCode: string
  readonly unitPrice: string
  readonly discount: string
  readonly net: string
  readonly taxes: readonly ReadTax[]
  readonly withholdings: readonly ReadTax[]
}
export interface ReadShipment {
  readonly date: string
  readonly time: string
  readonly plate: string
  readonly trailers: readonly string[]
  readonly drivers: ReadonlyArray<{ readonly name: string; readonly nationalId: string }>
  readonly carrier: { readonly taxId: string; readonly name: string } | null
}
export interface ReadDocument {
  readonly kind: 'invoice' | 'despatch'
  readonly number: string
  /** ETTN; küçük harf */
  readonly uuid: string
  readonly profile: string
  readonly type: string
  readonly issueDate: string
  readonly issueTime: string
  readonly dueDate: string
  readonly currency: string
  /** Dövizli belgede 1 birimin TL karşılığı */
  readonly rate: string
  readonly notes: readonly string[]
  readonly orders: readonly ReadReference[]
  readonly dispatches: readonly ReadReference[]
  /** İade edilen fatura */
  readonly returns: readonly ReadReference[]
  readonly supplier: ReadParty
  readonly customer: ReadParty
  readonly lines: readonly ReadLine[]
  readonly taxes: readonly ReadTax[]
  readonly withholdings: readonly ReadTax[]
  readonly totals: {
    readonly lines: string
    readonly discount: string
    readonly net: string
    readonly total: string
    readonly payable: string
  }
  readonly shipment: ReadShipment | null
}

/** Ondalık metin; UBL'de "+1.0", "1E3" gibi biçimler geçerli belgede bulunmaz */
const decimal = (e: XmlElement | undefined, path: string, what: string): string => {
  const v = textAt(e, path)
  if (v && !/^-?\d{1,18}(?:\.\d{1,20})?$/.test(v)) throw new XmlReadError(`${what} sayı değil: ${v.slice(0, 30)}`)
  return v || '0'
}
/** Ondalık metinlerin toplamı; kesir basamağı en uzun olanınkidir */
function sumText(values: readonly string[]): string {
  if (values.length < 2) return values[0] ?? '0'
  const scale = Math.max(...values.map((v) => v.split('.')[1]?.length ?? 0))
  const total = values.reduce((s, v) => {
    const [whole = '0', fraction = ''] = v.split('.')
    return s + BigInt(`${whole}${fraction.padEnd(scale, '0')}`)
  }, 0n)
  const digits = total.toString().replace('-', '').padStart(scale + 1, '0')
  return `${total < 0n ? '-' : ''}${digits.slice(0, digits.length - scale)}${scale ? `.${digits.slice(-scale)}` : ''}`
}
const spaced = (...parts: string[]) => parts.map((p) => p.trim()).filter(Boolean).join(' ')

function party(e: XmlElement | undefined): ReadParty {
  const p = at(e, 'Party')
  const ids = childrenOf(p, 'PartyIdentification').flatMap((x) => childrenOf(x, 'ID'))
  const taxId = ids.find((i) => ['VKN', 'TCKN'].includes((i.attrs.schemeID ?? '').toUpperCase()))?.text ?? ids[0]?.text ?? ''
  const a = at(p, 'PostalAddress')
  return {
    taxId,
    name: textAt(p, 'PartyName/Name') || spaced(textAt(p, 'Person/FirstName'), textAt(p, 'Person/MiddleName'), textAt(p, 'Person/FamilyName')),
    taxOffice: textAt(p, 'PartyTaxScheme/TaxScheme/Name'),
    street: spaced(textAt(a, 'StreetName'), textAt(a, 'BuildingName'), textAt(a, 'BuildingNumber'), textAt(a, 'Room')),
    district: textAt(a, 'CitySubdivisionName'),
    city: textAt(a, 'CityName'),
    postalCode: textAt(a, 'PostalZone'),
    country: textAt(a, 'Country/Name'),
    phone: textAt(p, 'Contact/Telephone'),
    email: textAt(p, 'Contact/ElectronicMail'),
  }
}
const taxesOf = (e: XmlElement, total: string): ReadTax[] =>
  childrenOf(e, total).flatMap((t) =>
    childrenOf(t, 'TaxSubtotal').map((s) => ({
      code: textAt(s, 'TaxCategory/TaxScheme/TaxTypeCode'),
      name: textAt(s, 'TaxCategory/TaxScheme/Name'),
      percent: decimal(s, 'Percent', 'Vergi oranı'),
      base: decimal(s, 'TaxableAmount', 'Matrah'),
      amount: decimal(s, 'TaxAmount', 'Vergi tutarı'),
      exemptionCode: textAt(s, 'TaxCategory/TaxExemptionReasonCode'),
      exemption: textAt(s, 'TaxCategory/TaxExemptionReason'),
    }))
  )
const reference = (e: XmlElement | undefined): ReadReference => ({ no: textAt(e, 'ID'), date: textAt(e, 'IssueDate') })
const item = (l: XmlElement) => {
  const i = at(l, 'Item')
  return {
    no: textAt(l, 'ID'),
    name: textAt(i, 'Name'),
    description: textAt(i, 'Description'),
    sellerCode: textAt(i, 'SellersItemIdentification/ID'),
    buyerCode: textAt(i, 'BuyersItemIdentification/ID'),
    barcode: textAt(i, 'StandardItemIdentification/ID'),
  }
}
function quantity(l: XmlElement, name: string) {
  return { qty: decimal(l, name, 'Miktar'), uomCode: at(l, name)?.attrs.unitCode ?? '' }
}

function invoiceLine(l: XmlElement): ReadLine {
  const allowances = childrenOf(l, 'AllowanceCharge').filter((a) => textAt(a, 'ChargeIndicator') !== 'true')
  return {
    ...item(l),
    ...quantity(l, 'InvoicedQuantity'),
    unitPrice: decimal(l, 'Price/PriceAmount', 'Birim fiyat'),
    discount: sumText(allowances.map((a) => decimal(a, 'Amount', 'İskonto'))),
    net: decimal(l, 'LineExtensionAmount', 'Satır tutarı'),
    taxes: taxesOf(l, 'TaxTotal'),
    withholdings: taxesOf(l, 'WithholdingTaxTotal'),
  }
}
function despatchLine(l: XmlElement): ReadLine {
  // Fiyat isteğe bağlıdır ve satırın gevşek "fatura satırı" ekinde taşınır.
  const priced = at(l, 'Shipment/GoodsItem/InvoiceLine')
  return {
    ...item(l),
    ...quantity(l, 'DeliveredQuantity'),
    unitPrice: decimal(priced, 'Price/PriceAmount', 'Birim fiyat'),
    discount: '0',
    net: decimal(priced, 'LineExtensionAmount', 'Satır tutarı'),
    taxes: [],
    withholdings: [],
  }
}
function shipmentOf(root: XmlElement): ReadShipment {
  const s = at(root, 'Shipment')
  const carrier = party({ name: '', attrs: {}, text: '', children: childrenOf(at(s, 'Delivery'), 'CarrierParty').map((c) => ({ ...c, name: 'Party' })) })
  return {
    date: textAt(s, 'Delivery/Despatch/ActualDespatchDate') || textAt(root, 'IssueDate'),
    time: textAt(s, 'Delivery/Despatch/ActualDespatchTime').slice(0, 8),
    plate: textAt(s, 'ShipmentStage/TransportMeans/RoadTransport/LicensePlateID'),
    trailers: childrenOf(s, 'TransportHandlingUnit').flatMap((u) => childrenOf(u, 'TransportEquipment').map((t) => textAt(t, 'ID'))).filter(Boolean),
    drivers: childrenOf(s, 'ShipmentStage').flatMap((x) =>
      childrenOf(x, 'DriverPerson').map((d) => ({ name: spaced(textAt(d, 'FirstName'), textAt(d, 'FamilyName')), nationalId: textAt(d, 'NationalityID') }))
    ),
    carrier: carrier.name || carrier.taxId ? { taxId: carrier.taxId, name: carrier.name } : null,
  }
}

/** Okunamayan ya da zorunlu bilgisi eksik belgede XmlReadError fırlatır. */
export function readUbl(xml: string): ReadDocument {
  const root = readXml(xml)
  const invoice = root.name === 'Invoice'
  if (!invoice && root.name !== 'DespatchAdvice') throw new XmlReadError(`Beklenmeyen belge türü: ${root.name.slice(0, 40)}`)
  const number = textAt(root, 'ID')
  const uuid = textAt(root, 'UUID').toLowerCase()
  const issueDate = textAt(root, 'IssueDate')
  if (!number || !/^[0-9a-f-]{36}$/.test(uuid) || !/^\d{4}-\d{2}-\d{2}$/.test(issueDate))
    throw new XmlReadError('Belgenin numarası, ETTN’si ya da tarihi eksik.')
  const total = at(root, 'LegalMonetaryTotal')
  return {
    kind: invoice ? 'invoice' : 'despatch',
    number,
    uuid,
    profile: textAt(root, 'ProfileID'),
    type: textAt(root, invoice ? 'InvoiceTypeCode' : 'DespatchAdviceTypeCode'),
    issueDate,
    issueTime: textAt(root, 'IssueTime').slice(0, 8),
    dueDate: textAt(root, 'PaymentMeans/PaymentDueDate') || textAt(root, 'PaymentTerms/PaymentDueDate'),
    currency: textAt(root, 'DocumentCurrencyCode') || 'TRY',
    rate: textAt(root, 'PricingExchangeRate/CalculationRate'),
    notes: childrenOf(root, 'Note').map((n) => n.text).filter(Boolean),
    orders: childrenOf(root, 'OrderReference').map(reference).filter((r) => r.no),
    dispatches: childrenOf(root, 'DespatchDocumentReference').map(reference).filter((r) => r.no),
    returns: childrenOf(root, 'BillingReference').map((b) => reference(at(b, 'InvoiceDocumentReference'))).filter((r) => r.no),
    supplier: party(at(root, invoice ? 'AccountingSupplierParty' : 'DespatchSupplierParty')),
    customer: party(at(root, invoice ? 'AccountingCustomerParty' : 'DeliveryCustomerParty')),
    lines: childrenOf(root, invoice ? 'InvoiceLine' : 'DespatchLine').map(invoice ? invoiceLine : despatchLine),
    taxes: taxesOf(root, 'TaxTotal'),
    withholdings: taxesOf(root, 'WithholdingTaxTotal'),
    totals: {
      lines: decimal(total, 'LineExtensionAmount', 'Toplam'),
      discount: decimal(total, 'AllowanceTotalAmount', 'İskonto toplamı'),
      net: decimal(total, 'TaxExclusiveAmount', 'Matrah'),
      total: decimal(total, 'TaxInclusiveAmount', 'Vergiler dahil toplam'),
      payable: decimal(total, 'PayableAmount', 'Ödenecek tutar'),
    },
    shipment: invoice ? null : shipmentOf(root),
  }
}
