/** Muayeneler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetProduct as ProductGetProduct } from '@atlas/addon-product/contracts'
import { GetPartner as ContactsGetPartner } from '@atlas/addon-contacts/contracts'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { InspectionRefs } from '../../application/inspection.ts'
import type { QualityTables } from '../../application/tables.ts'

export const inspectionRefs = (t: Pick<QualityTables, 'plans'>, bus: () => QueryBus): InspectionRefs => ({
  planId: (id) => t.plans.findOne({ id }),
  variantId: (id) => bus().ask(ProductGetProduct, { variantId: id }),
  supplierId: (id) => bus().ask(ContactsGetPartner, { id }),
  inspectorId: (id) => bus().ask(BaseGetUser, { id }),
})
