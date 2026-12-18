/** base birim sözleşmeleri (Bölüm 4.4: başka modülün contracts/ klasörü yalnızca adapters/ içinden). */
import type { QueryBus } from '@atlas/sdk'
import { ListUomCategories, ListUoms } from '@atlas/addon-base/contracts'
import type { Units } from '../../application/ports/units.ts'

export function baseUnits(bus: () => QueryBus): Units {
  return {
    async list() {
      const [categories, uoms] = await Promise.all([bus().ask(ListUomCategories, {}), bus().ask(ListUoms, {})])
      const convertible = new Map(categories.map((c) => [c.code, c.isConvertible]))
      return uoms
        .filter((u) => u.isActive)
        .map((u) => ({
          code: u.code,
          name: u.name,
          symbol: u.symbol,
          categoryCode: u.categoryCode,
          categoryName: u.categoryName,
          convertible: convertible.get(u.categoryCode) ?? false,
          factor: u.factor,
          rounding: u.rounding,
        }))
    },
  }
}
