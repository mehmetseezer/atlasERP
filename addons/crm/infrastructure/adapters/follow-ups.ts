/** Takip listesinin başka modüllerden okuduğu bilgiler (contacts ve sales sözleşmeleri). */
import { AuthorizationError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { ListPartners } from '@atlas/addon-contacts/contracts'
import { ListQuotations } from '@atlas/addon-sales/contracts'
import type { FollowUpSources } from '../../application/follow-ups.ts'
import type { OpenQuotes } from '../../application/closing.ts'

/** Görme izni olmayan bilgi boş kalır; liste yine açılır. */
async function readable<T>(load: () => Promise<T[]>): Promise<T[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

export const followUpSources = (bus: () => QueryBus): FollowUpSources => ({
  partners: () => readable(() => bus().ask(ListPartners, {})),
  sentQuotes: async () =>
    (await readable(() => bus().ask(ListQuotations, { status: 'sent' }))).filter((q) => q.source && q.followUpDate).map((q) => ({ id: q.id, source: q.source, followUpOn: q.followUpDate })),
})

export const openQuotes = (bus: () => QueryBus): OpenQuotes => async (opportunityId) =>
  (await readable(() => bus().ask(ListQuotations, { source: opportunityId }))).filter((q) => q.status === 'draft' || q.status === 'sent').map((q) => ({ id: q.id, number: q.number }))
