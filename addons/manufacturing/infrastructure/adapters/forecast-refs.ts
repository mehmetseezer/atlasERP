/** Satış tahminleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetProduct as ProductGetProduct } from '@atlas/addon-product/contracts'
import { GetWarehouse as StockGetWarehouse } from '@atlas/addon-stock/contracts'
import type { ForecastRefs } from '../../application/forecast.ts'

export const forecastRefs = (bus: () => QueryBus): ForecastRefs => ({
  variantId: (id) => bus().ask(ProductGetProduct, { variantId: id }),
  warehouseId: (id) => bus().ask(StockGetWarehouse, { id }),
})
