/** Bakım ekipleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { TeamRefs } from '../../application/team.ts'

export const teamRefs = (bus: () => QueryBus): TeamRefs => ({
  managerId: (id) => bus().ask(BaseGetUser, { id }),
})
