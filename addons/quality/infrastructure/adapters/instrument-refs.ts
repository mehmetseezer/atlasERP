/** Ölçüm aletleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { InstrumentRefs } from '../../application/instrument.ts'

export const instrumentRefs = (bus: () => QueryBus): InstrumentRefs => ({
  responsibleId: (id) => bus().ask(BaseGetUser, { id }),
})
