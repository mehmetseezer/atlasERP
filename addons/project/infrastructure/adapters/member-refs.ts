/** Ekip ve ücretler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { MemberRefs } from '../../application/member.ts'
import type { ProjectTables } from '../../application/tables.ts'

export const memberRefs = (t: Pick<ProjectTables, 'projects'>, bus: () => QueryBus): MemberRefs => ({
  projectId: (id) => t.projects.findOne({ id }),
  userId: (id) => bus().ask(BaseGetUser, { id }),
})
