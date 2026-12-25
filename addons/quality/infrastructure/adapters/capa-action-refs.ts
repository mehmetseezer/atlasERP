/** DÖF aksiyonları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { CapaActionRefs } from '../../application/capa-action.ts'
import type { QualityTables } from '../../application/tables.ts'

export const capaActionRefs = (t: Pick<QualityTables, 'capas'>, bus: () => QueryBus): CapaActionRefs => ({
  capaId: (id) => t.capas.findOne({ id }),
  ownerId: (id) => bus().ask(BaseGetUser, { id }),
})
