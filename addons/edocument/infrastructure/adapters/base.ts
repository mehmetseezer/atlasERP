/** base şirket ve vergi kodu sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden). */
import { AuthorizationError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { GetCompany, ListTaxExemptions, ListWithholdingTypes } from '@atlas/addon-base/contracts'
import type { References } from '../../application/ports/sources.ts'

export function baseReferences(bus: () => QueryBus): References {
  return {
    async company() {
      try {
        const c = await bus().ask(GetCompany, {})
        return {
          name: c.legalName,
          taxNumber: c.taxNumber,
          taxOffice: c.taxOffice,
          address: c.address,
          phone: c.phone,
          email: c.email,
          mersisNo: c.mersisNo,
        }
      } catch (error) {
        if (error instanceof AuthorizationError)
          throw new AuthorizationError(
            'e-Belge ayarları şirket kartını okur; rolünüzde "base.company.read" izni de olmalı.',
            { cause: error }
          )
        throw error
      }
    },
    exemptions: async () => new Map((await bus().ask(ListTaxExemptions, {})).map((e) => [e.code, e.name])),
    withholdings: async () =>
      new Map(
        (await bus().ask(ListWithholdingTypes, {})).map((w) => [
          w.code,
          { name: w.name, percent: Math.round((w.rate.numerator * 100) / w.rate.denominator) },
        ])
      ),
  }
}
