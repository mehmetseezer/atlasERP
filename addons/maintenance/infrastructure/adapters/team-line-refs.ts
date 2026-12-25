/** Bakım ekibi satırları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { TeamLineRefs } from '../../application/team-line.ts'

export const teamLineRefs = (bus: () => QueryBus): TeamLineRefs => ({
  userId: (id) => bus().ask(BaseGetUser, { id }),
})
