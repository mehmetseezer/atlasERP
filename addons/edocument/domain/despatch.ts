/**
 * UBL-TR 1.2.1 sevk irsaliyesi üretimi (GİB e-İrsaliye paketi, UBL-DespatchAdvice-2.1). Saf TypeScript: I/O yok.
 * Öğe sırası şemanındır, değiştirilmemelidir.
 */
import { __ } from '@atlas/kernel'
import { party, partyIssues, signature, splitName, taxIdNode, address, type UblParty } from './ubl-party.ts'
import { el, opt, toXml } from './xml.ts'

/**
 * GİB e-İrsaliye sanal alıcısı: alıcı e-İrsaliye kullanıcısı değilse belge gerçek alıcının bilgisiyle düzenlenir ama
 * buraya iletilir (GİB e-İrsaliye Uygulama Kılavuzu).
 */
export const VIRTUAL_RECEIVER_VKN = '3900892152'

export interface UblDespatch {
  readonly number: string
  readonly uuid: string
  readonly issueDate: string
  readonly issueTime: string
  /** Fiili sevk; irsaliye mal yola çıkarken düzenlenir */
  readonly despatchDate: string
  readonly despatchTime: string
  readonly notes: readonly string[]
  readonly supplier: UblParty
  readonly customer: UblParty
  /** Alıcının adresinden farklı teslim yeri; serbest metin */
  readonly deliveryAddress: string
  readonly plate: string
  readonly trailer: string
  readonly driver: { readonly name: string; readonly nationalId: string }
  readonly carrier: { readonly name: string; readonly taxId: string }
  readonly lines: ReadonlyArray<{ readonly name: string; readonly code: string; readonly qty: string; readonly uomCode: string }>
}

const plateText = (plate: string) => plate.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** GİB, malı kendi aracıyla taşıyandan plaka ve sürücü, taşıtandan taşıyıcı bilgisi ister. */
export function despatchIssues(d: UblDespatch): string[] {
  const out = partyIssues(__('Alıcı'), d.customer)
  if (!d.lines.length) out.push(__('Sevk edilen satır yok.'))
  const driver = d.driver.name.trim() !== '' || d.driver.nationalId !== ''
  const carrier = d.carrier.name.trim() !== '' || d.carrier.taxId !== ''
  const ownVehicle = plateText(d.plate) !== '' || driver
  if (!ownVehicle && !carrier) out.push(__('Araç plakası ve sürücü ya da taşıyıcı firma gerekli.'))
  if (ownVehicle && !carrier) {
    if (!plateText(d.plate)) out.push(__('Araç plakası gerekli.'))
    if (!driver) out.push(__('Sürücünün adı ve TCKN’si gerekli.'))
  }
  if (driver) {
    if (!splitName(d.driver.name).first) out.push(__('Sürücünün adı ve soyadı gerekli.'))
    if (!/^\d{11}$/.test(d.driver.nationalId)) out.push(__('Sürücünün 11 haneli TCKN’si gerekli.'))
  }
  if (carrier) {
    if (!d.carrier.name.trim()) out.push(__('Taşıyıcının unvanı gerekli.'))
    if (!/^\d{10,11}$/.test(d.carrier.taxId)) out.push(__('Taşıyıcının VKN ya da TCKN’si gerekli.'))
  }
  return out
}

export function buildDespatchXml(d: UblDespatch): string {
  const driver = splitName(d.driver.name)
  const person = d.carrier.taxId.length === 11 ? splitName(d.carrier.name) : undefined
  const plate = plateText(d.plate)
  return toXml(
    el(
      'DespatchAdvice',
      [
        el('cbc:UBLVersionID', '2.1'),
        el('cbc:CustomizationID', 'TR1.2.1'),
        el('cbc:ProfileID', 'TEMELIRSALIYE'),
        el('cbc:ID', d.number),
        el('cbc:CopyIndicator', 'false'),
        el('cbc:UUID', d.uuid),
        el('cbc:IssueDate', d.issueDate),
        el('cbc:IssueTime', d.issueTime),
        el('cbc:DespatchAdviceTypeCode', 'SEVK'),
        ...d.notes.map((n) => opt('cbc:Note', n.trim())),
        el('cbc:LineCountNumeric', String(d.lines.length)),
        signature(d.supplier, d.number),
        party('cac:DespatchSupplierParty', d.supplier),
        party('cac:DeliveryCustomerParty', d.customer),
        el('cac:Shipment', [
          el('cbc:ID', '1'),
          plate || d.driver.name
            ? el('cac:ShipmentStage', [
                plate
                  ? el('cac:TransportMeans', [el('cac:RoadTransport', [el('cbc:LicensePlateID', plate, { schemeID: 'PLAKA' })])])
                  : undefined,
                d.driver.name
                  ? el('cac:DriverPerson', [
                      el('cbc:FirstName', driver.first),
                      el('cbc:FamilyName', driver.family),
                      el('cbc:Title', 'Şoför'),
                      el('cbc:NationalityID', d.driver.nationalId),
                    ])
                  : undefined,
              ])
            : undefined,
          el('cac:Delivery', [
            d.deliveryAddress
              ? address({ ...d.customer, street: d.deliveryAddress.replace(/\s+/g, ' '), postalCode: '' }, 'cac:DeliveryAddress')
              : undefined,
            d.carrier.taxId
              ? el('cac:CarrierParty', [
                  el('cac:PartyIdentification', [taxIdNode(d.carrier.taxId)]),
                  person ? undefined : el('cac:PartyName', [el('cbc:Name', d.carrier.name)]),
                  // Şema il ve ilçe ister; taşıyıcının adresi transferde tutulmaz, bilinmediği yazılır.
                  el('cac:PostalAddress', [
                    el('cbc:CitySubdivisionName', '-'),
                    el('cbc:CityName', '-'),
                    el('cac:Country', [el('cbc:Name', 'Türkiye')]),
                  ]),
                  person ? el('cac:Person', [el('cbc:FirstName', person.first), el('cbc:FamilyName', person.family)]) : undefined,
                ])
              : undefined,
            el('cac:Despatch', [
              el('cbc:ActualDespatchDate', d.despatchDate),
              el('cbc:ActualDespatchTime', d.despatchTime),
            ]),
          ]),
          plateText(d.trailer)
            ? el('cac:TransportHandlingUnit', [
                el('cac:TransportEquipment', [el('cbc:ID', plateText(d.trailer), { schemeID: 'DORSEPLAKA' })]),
              ])
            : undefined,
        ]),
        ...d.lines.map((l, i) =>
          el('cac:DespatchLine', [
            el('cbc:ID', String(i + 1)),
            el('cbc:DeliveredQuantity', l.qty, { unitCode: l.uomCode }),
            el('cac:OrderLineReference', [el('cbc:LineID', String(i + 1))]),
            el('cac:Item', [
              el('cbc:Name', l.name),
              l.code ? el('cac:SellersItemIdentification', [el('cbc:ID', l.code)]) : undefined,
            ]),
          ])
        ),
      ],
      {
        xmlns: 'urn:oasis:names:specification:ubl:schema:xsd:DespatchAdvice-2',
        'xmlns:cac': 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
        'xmlns:cbc': 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
      }
    )
  )
}
