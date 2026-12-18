/**
 * base sözleşmeleri üzerinden ana veri okuması (Bölüm 4.4: başka modülün contracts/ klasörü
 * yalnızca adapters/ içinden kullanılır). base'in bu sorguları herkese açıktır.
 */
import type { QueryBus } from '@atlas/sdk'
import {
  ListBanks,
  ListCities,
  ListColleagues,
  ListCountries,
  ListCurrencies,
  ListDistricts,
  ListIncoterms,
  ListPaymentTerms,
  ListTaxOffices,
} from '@atlas/addon-base/contracts'
import type { ReferenceData, ReferenceLists } from '../../application/ports/reference-data.ts'

export function baseReferences(bus: () => QueryBus): ReferenceData {
  const lists: ReferenceLists = {
    countries: async () => (await bus().ask(ListCountries, {})).map((c) => ({ code: c.code, name: c.name })),
    cities: async (countryCode) =>
      (await bus().ask(ListCities, { countryCode })).map((c) => ({
        code: c.code,
        name: c.name,
        plateCode: c.plateCode,
      })),
    districts: async (cityCode) =>
      (await bus().ask(ListDistricts, { cityCode })).map((d) => ({ id: d.id, name: d.name })),
    taxOffices: async () =>
      (await bus().ask(ListTaxOffices, {})).map((o) => ({
        id: o.id,
        code: o.code,
        name: o.name,
        cityName: o.cityName,
      })),
    currencies: async () => (await bus().ask(ListCurrencies, {})).map((c) => ({ code: c.code, name: c.name })),
    paymentTerms: async () =>
      (await bus().ask(ListPaymentTerms, {})).map((t) => ({ id: t.id, name: t.name, summary: t.summary })),
    incoterms: async () => (await bus().ask(ListIncoterms, {})).map((i) => ({ code: i.code, name: i.name })),
    banks: async (includeInactive) =>
      (await bus().ask(ListBanks, includeInactive ? { includeInactive } : {})).map((b) => ({
        id: b.id,
        name: b.name,
        eftCode: b.eftCode,
      })),
    users: async () => (await bus().ask(ListColleagues, {})).map((u) => ({ id: u.id, name: u.name })),
  }
  return {
    lists,
    country: async (code) => (await lists.countries()).some((c) => c.code === code),
    city: async (code, countryCode) => (await lists.cities(countryCode)).some((c) => c.code === code),
    district: async (id, cityCode) => (await lists.districts(cityCode)).some((d) => d.id === id),
    taxOffice: async (id) => (await lists.taxOffices()).some((o) => o.id === id),
    currency: async (code) => (await lists.currencies()).some((c) => c.code === code),
    paymentTerm: async (id) => (await lists.paymentTerms()).some((t) => t.id === id),
    incoterm: async (code) => (await lists.incoterms()).some((i) => i.code === code),
    bank: async (id) => (await lists.banks(false)).some((b) => b.id === id),
    user: async (id) => (await lists.users()).some((u) => u.id === id),
  }
}
