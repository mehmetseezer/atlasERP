/** UBL-TR belgelerinde gönderici, alıcı ve imza bölümleri; fatura ve irsaliyede aynıdır. Saf TypeScript: I/O yok. */
import { __ } from '@atlas/kernel'
import { el, opt, type XmlNode } from './xml.ts'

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
  if (isPerson(p.taxId) && p.name.trim()) need(splitName(p.name).first !== '', __('gerçek kişide ad ve soyad gerekli.'))
  need(p.street.trim() !== '', 'adres gerekli.')
  need(p.city.trim() !== '', 'adreste il gerekli.')
  if (p.country.code === 'TR') need(p.district.trim() !== '', __('adreste ilçe gerekli.'))
  return out
}

export const taxIdNode = (value: string) => el('cbc:ID', value, { schemeID: isPerson(value) ? 'TCKN' : 'VKN' })

export const address = (p: UblParty, name = 'cac:PostalAddress') =>
  el(name, [
    el('cbc:StreetName', p.street),
    el('cbc:CitySubdivisionName', p.district || p.city),
    el('cbc:CityName', p.city),
    opt('cbc:PostalZone', p.postalCode),
    el('cac:Country', [el('cbc:IdentificationCode', p.country.code), el('cbc:Name', p.country.name)]),
  ])

export function party(wrapper: string, p: UblParty): XmlNode {
  const person = isPerson(p.taxId) ? splitName(p.name) : undefined
  return el(wrapper, [
    el('cac:Party', [
      opt('cbc:WebsiteURI', p.website),
      el('cac:PartyIdentification', [taxIdNode(p.taxId)]),
      p.mersisNo ? el('cac:PartyIdentification', [el('cbc:ID', p.mersisNo, { schemeID: 'MERSISNO' })]) : undefined,
      person ? undefined : el('cac:PartyName', [el('cbc:Name', p.name)]),
      address(p),
      p.taxOffice ? el('cac:PartyTaxScheme', [el('cac:TaxScheme', [el('cbc:Name', p.taxOffice)])]) : undefined,
      p.phone || p.email ? el('cac:Contact', [opt('cbc:Telephone', p.phone), opt('cbc:ElectronicMail', p.email)]) : undefined,
      person ? el('cac:Person', [el('cbc:FirstName', person.first), el('cbc:FamilyName', person.family)]) : undefined,
    ]),
  ])
}

export const signature = (p: UblParty, documentNo: string) =>
  el('cac:Signature', [
    el('cbc:ID', p.taxId, { schemeID: 'VKN_TCKN' }),
    el('cac:SignatoryParty', [el('cac:PartyIdentification', [taxIdNode(p.taxId)]), address(p)]),
    el('cac:DigitalSignatureAttachment', [el('cac:ExternalReference', [el('cbc:URI', `#Signature_${documentNo}`)])]),
  ])
