/** Mükerrer taramasının cari kaynağı (contacts sözleşmeleri). */
import { AuthorizationError, NotFoundError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { GetPartner, ListPartners } from '@atlas/addon-contacts/contracts'
import type { PartnerDirectory } from '../../application/lead-duplicates.ts'

export const partnerDirectory = (bus: () => QueryBus): PartnerDirectory => ({
  async list() {
    try {
      return await bus().ask(ListPartners, {})
    } catch (error) {
      if (error instanceof AuthorizationError) return []
      throw error
    }
  },
  async exists(id) {
    try {
      return (await bus().ask(GetPartner, { id })).isActive
    } catch (error) {
      if (error instanceof NotFoundError) return false
      throw error
    }
  },
})
