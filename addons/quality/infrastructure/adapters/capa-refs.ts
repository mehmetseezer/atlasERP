/** DÖF kayıtları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { CapaRefs } from '../../application/capa.ts'

export const capaRefs = (bus: () => QueryBus): CapaRefs => ({
  ownerId: (id) => bus().ask(BaseGetUser, { id }),
})
