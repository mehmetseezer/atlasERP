/** İş merkezleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetPartner as ContactsGetPartner } from '@atlas/addon-contacts/contracts'
import type { WorkcenterRefs } from '../../application/workcenter.ts'

export const workcenterRefs = (bus: () => QueryBus): WorkcenterRefs => ({
  supplierId: (id) => bus().ask(ContactsGetPartner, { id }),
})
