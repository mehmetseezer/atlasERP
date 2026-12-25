/** Vardiyalar: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { ShiftRefs } from '../../application/shift.ts'
import type { PosTables } from '../../application/tables.ts'

export const shiftRefs = (t: Pick<PosTables, 'registers' | 'stores'>, bus: () => QueryBus): ShiftRefs => ({
  registerId: (id) => t.registers.findOne({ id }),
  storeId: (id) => t.stores.findOne({ id }),
  cashierId: (id) => bus().ask(BaseGetUser, { id }),
})
