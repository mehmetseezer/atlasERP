/** Mağazalar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetWarehouse as StockGetWarehouse } from '@atlas/addon-stock/contracts'
import { GetPricelist as ProductGetPricelist } from '@atlas/addon-product/contracts'
import { GetPartner as ContactsGetPartner } from '@atlas/addon-contacts/contracts'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { StoreRefs } from '../../application/store.ts'

export const storeRefs = (bus: () => QueryBus): StoreRefs => ({
  warehouseId: (id) => bus().ask(StockGetWarehouse, { id }),
  pricelistId: (id) => bus().ask(ProductGetPricelist, { id }),
  customerId: (id) => bus().ask(ContactsGetPartner, { id }),
  managerId: (id) => bus().ask(BaseGetUser, { id }),
  technicalUserId: (id) => bus().ask(BaseGetUser, { id }),
})
