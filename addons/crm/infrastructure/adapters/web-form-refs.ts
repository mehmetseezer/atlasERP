/** Web formları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { QueryBus } from '@atlas/sdk'
import { GetUser as BaseGetUser } from '@atlas/addon-base/contracts'
import type { WebFormRefs } from '../../application/web-form.ts'
import type { CrmTables } from '../../application/tables.ts'

export const webFormRefs = (t: Pick<CrmTables, 'sources' | 'campaigns'>, bus: () => QueryBus): WebFormRefs => ({
  sourceId: (id) => t.sources.findOne({ id }),
  campaignId: (id) => t.campaigns.findOne({ id }),
  ownerId: (id) => bus().ask(BaseGetUser, { id }),
})
