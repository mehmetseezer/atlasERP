/** Ekip üyeleri: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { TeamMemberRefs } from '../../application/team-member.ts'
import type { HelpdeskTables } from '../../application/tables.ts'

export const teamMemberRefs = (t: Pick<HelpdeskTables, 'teams'>, bus: () => QueryBus): TeamMemberRefs => ({
  teamId: (id) => t.teams.findOne({ id }),
  userId: (id) => bus().ask(BaseGetUser, { id }),
})
