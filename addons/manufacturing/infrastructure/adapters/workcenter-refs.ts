/** İş merkezleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetPartner as ContactsGetPartner } from '@atlas/addon-contacts/contracts'
import type { WorkcenterRefs } from '../../application/workcenter.ts'

export const workcenterRefs = (bus: () => QueryBus): WorkcenterRefs => ({
  // Fasoncu, tedarikçi rolünde bir caridir: hizmet siparişi ona açılır.
  supplierId: async (id) => ((await bus().ask(ContactsGetPartner, { id })).roles.includes('supplier') ? true : undefined),
})
