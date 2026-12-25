/** Kontrol planları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetCategory as ProductGetCategory, GetProductTemplate as ProductGetProductTemplate } from '@atlas/addon-product/contracts'
import { GetPartner as ContactsGetPartner } from '@atlas/addon-contacts/contracts'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { PlanRefs } from '../../application/plan.ts'
import type { QualityTables } from '../../application/tables.ts'

export const planRefs = (t: Pick<QualityTables, 'aqlTables'>, bus: () => QueryBus): PlanRefs => ({
  productId: (id) => bus().ask(ProductGetProductTemplate, { id }),
  categoryId: (id) => bus().ask(ProductGetCategory, { id }),
  supplierId: (id) => bus().ask(ContactsGetPartner, { id }),
  aqlTableId: (id) => t.aqlTables.findOne({ id }),
  inspectorId: (id) => bus().ask(BaseGetUser, { id }),
  rejectNotifyId: (id) => bus().ask(BaseGetUser, { id }),
})
