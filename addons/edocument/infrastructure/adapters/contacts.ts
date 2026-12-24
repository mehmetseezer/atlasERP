/** Cari ve adres sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden). */
import { NotFoundError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { ListCities, ListCountries, ListDistricts, ListTaxOffices } from '@atlas/addon-base/contracts'
import { GetPartner, ListPartners } from '@atlas/addon-contacts/contracts'
import type { Receivers } from '../../application/ports/sources.ts'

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
