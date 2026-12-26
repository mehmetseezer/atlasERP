/** İskonto anlaşmaları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetPartner as ContactsGetPartner, GetPartnerGroup as ContactsGetPartnerGroup } from '@atlas/addon-contacts/contracts'
import { GetCategory as ProductGetCategory, GetProduct as ProductGetProduct } from '@atlas/addon-product/contracts'
import type { DiscountAgreementRefs } from '../../application/discount-agreement.ts'

export const discountAgreementRefs = (bus: () => QueryBus): DiscountAgreementRefs => ({
  partnerGroupId: (id) => bus().ask(ContactsGetPartnerGroup, { id }),
  customerId: (id) => bus().ask(ContactsGetPartner, { id }),
  categoryId: (id) => bus().ask(ProductGetCategory, { id }),
  variantId: (id) => bus().ask(ProductGetProduct, { variantId: id }),
})
