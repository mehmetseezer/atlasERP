/** Uygunsuzluklar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetProduct as ProductGetProduct } from '@atlas/addon-product/contracts'
import { GetPartner as ContactsGetPartner } from '@atlas/addon-contacts/contracts'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { NcrRefs } from '../../application/ncr.ts'
import type { QualityTables } from '../../application/tables.ts'

export const ncrRefs = (t: Pick<QualityTables, 'ncrTypes' | 'capas'>, bus: () => QueryBus): NcrRefs => ({
  typeId: (id) => t.ncrTypes.findOne({ id }),
  variantId: (id) => bus().ask(ProductGetProduct, { variantId: id }),
  supplierId: (id) => bus().ask(ContactsGetPartner, { id }),
  customerId: (id) => bus().ask(ContactsGetPartner, { id }),
  responsibleId: (id) => bus().ask(BaseGetUser, { id }),
  capaId: (id) => t.capas.findOne({ id }),
})
