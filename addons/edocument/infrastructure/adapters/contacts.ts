/** Cari ve adres sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden). */
import { DomainError, NotFoundError, __ } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import { ListCities, ListCountries, ListDistricts, ListTaxOffices } from '@atlas/addon-base/contracts'
import { CreatePartner, GetPartner, ListPartners, PagePartners, SavePartnerAddress } from '@atlas/addon-contacts/contracts'
import type { Receivers } from '../../application/ports/sources.ts'
import type { InboxPartners } from '../../application/ports/targets.ts'

export {
  PartnerCreatedV1,
  PartnerUpdatedV1,
  parsePartnerCreatedV1,
  parsePartnerUpdatedV1,
} from '@atlas/addon-contacts/contracts'

/** Gerçek kişi mükellef GİB'de TCKN'siyle kayıtlıdır; VKN'si olsa da TCKN kullanılır. */
const taxIdOf = (p: { kind: string; taxNumber: string; nationalId: string }) =>
  p.kind === 'person' ? p.nationalId || p.taxNumber : p.taxNumber || p.nationalId

export function contactsReceivers(bus: () => QueryBus): Receivers {
  return {
    async get(partnerId) {
      let p
      try {
        p = await bus().ask(GetPartner, { id: partnerId })
      } catch (error) {
        if (error instanceof NotFoundError) return undefined
        throw error
      }
      // finance'in fatura adresi seçimiyle aynı sıra
      const a =
        p.addresses.find((x) => x.type === 'invoice' && x.isDefault) ??
        p.addresses.find((x) => x.type === 'invoice') ??
        p.addresses.find((x) => x.isDefault) ??
        p.addresses[0]
      const countryCode = a?.countryCode ?? p.countryCode
      const [countries, cities, districts, offices] = await Promise.all([
        bus().ask(ListCountries, {}),
        a?.cityCode ? bus().ask(ListCities, {}) : [],
        a?.cityCode && a.districtId ? bus().ask(ListDistricts, { cityCode: a.cityCode }) : [],
        p.taxOfficeId ? bus().ask(ListTaxOffices, {}) : [],
      ])
      const city = cities.find((c) => c.code === a?.cityCode)?.name ?? ''
      const countryName = countries.find((c) => c.code === countryCode)?.name ?? countryCode
      return {
        id: p.id,
        name: p.name,
        taxId: taxIdOf(p),
        countryCode,
        countryName,
        taxOffice: offices.find((o) => o.id === p.taxOfficeId)?.name ?? '',
        street: a ? [a.line1, a.line2].filter(Boolean).join(' ') : '',
        district: districts.find((d) => d.id === a?.districtId)?.name ?? '',
        // Yurt dışı adreste il listesi yoktur; UBL'de il zorunlu olduğu için ülke yazılır.
        city: city || (a && countryCode !== 'TR' ? countryName : ''),
        postalCode: a?.postalCode ?? '',
        phone: p.phone,
        email: p.email,
        website: p.website,
        mersisNo: p.mersisNo,
      }
    },
    async taxIds() {
      const partners = (await bus().ask(ListPartners, {})).filter((p) => p.isActive && p.countryCode === 'TR')
      const ids: string[] = []
      // Özet VKN'yi öne alır; gerçek kişinin TCKN'si kartındadır.
      for (const p of partners)
        ids.push(p.kind === 'person' ? taxIdOf(await bus().ask(GetPartner, { id: p.id })) : p.taxId)
      return [...new Set(ids.filter((id) => /^\d{10,11}$/.test(id)))]
    },
  }
}

/** "KADIKÖY VERGİ DAİRESİ MÜDÜRLÜĞÜ", "Kadıköy V.D." → "kadıköy" */
const plain = (text: string) =>
  text
    .toLocaleLowerCase('tr-TR')
    .replace(/vergi dairesi( müdürlüğü| başkanlığı)?|\bv\.?\s?d\.?(?=\s|$)/g, '')
    .replace(/[^\p{L}\d]+/gu, ' ')
    .trim()

export function contactsInboxPartners(bus: () => QueryBus, commands: () => CommandBus): InboxPartners {
  return {
    async find(taxId) {
      const { rows } = await bus().ask(PagePartners, { grid: { page: 1, perPage: 10, field: 'taxId', term: taxId } })
      // Arama VKN'nin başına bakar, TCKN'yi tam arar. Gerçek kişinin özetinde VKN'si yazabilir.
      const found = rows.find((p) => p.taxId === taxId) ?? (taxId.length === 11 ? rows[0] : undefined)
      return found && { id: found.id, name: found.name }
    },
    async create(party) {
      const person = party.taxId.length === 11
      const offices = party.taxOffice ? await bus().ask(ListTaxOffices, {}) : []
      const office = offices.find((o) => plain(o.name) === plain(party.taxOffice))
      if (!person && !office)
        throw new DomainError(
          __('{name} için cari kartı açılamadı: belgedeki vergi dairesi ({taxOffice}) listede yok. Cari kartını VKN {taxId} ile elle açıp yeniden deneyin.', { name: party.name, taxOffice: party.taxOffice || __('boş'), taxId: party.taxId })
        )
      const created = await commands().dispatch(CreatePartner, {
        kind: person ? 'person' : 'company',
        name: party.name,
        countryCode: 'TR',
        roles: ['supplier'],
        ...(person ? { nationalId: party.taxId } : { taxNumber: party.taxId, taxOfficeId: office!.id }),
        ...(party.phone ? { phone: party.phone } : {}),
        ...(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(party.email) ? { email: party.email } : {}),
      })
      const city = (await bus().ask(ListCities, {})).find((c) => plain(c.name) === plain(party.city))
      const district = city && (await bus().ask(ListDistricts, { cityCode: city.code })).find((d) => plain(d.name) === plain(party.district))
      if (party.street)
        await commands().dispatch(SavePartnerAddress, {
          partnerId: created.id,
          type: 'invoice',
          line1: party.street.slice(0, 200),
          countryCode: 'TR',
          isDefault: true,
          ...(city ? { cityCode: city.code } : {}),
          ...(district ? { districtId: district.id } : {}),
          ...(/^\d{5}$/.test(party.postalCode) ? { postalCode: party.postalCode } : {}),
        })
      return { id: created.id, name: created.name }
    },
  }
}
