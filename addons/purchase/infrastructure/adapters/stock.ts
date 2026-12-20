/** stock sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden). stock opsiyoneldir. */
import type { QueryBus } from '@atlas/sdk'
import { ListWarehouses } from '@atlas/addon-stock/contracts'
import type { Warehouses } from '../../application/ports/catalog.ts'

export function stockWarehouses(bus: () => QueryBus): Warehouses {
  return {
    list: async () =>
      (await bus().ask(ListWarehouses, { activeOnly: true })).map((w) => ({ id: w.id, code: w.code, name: w.name })),
  }
}
