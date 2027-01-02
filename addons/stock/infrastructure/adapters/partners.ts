/** contacts sözleşmeleri (isteğe bağlı bağımlılık): malın sahibi olabilecek cariler. */
import { AuthorizationError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { ListPartnerNames } from '@atlas/addon-contacts/contracts'
import type { Partners } from '../../application/ports/partners.ts'

export const partners = (bus: () => QueryBus, installed: () => boolean): Partners => ({
  async list(ids) {
    if (!installed()) return undefined
    try {
      return (await bus().ask(ListPartnerNames, ids ? { ids } : {})).map((p) => ({ id: p.id, name: p.name }))
    } catch (error) {
      if (error instanceof AuthorizationError) return undefined
      throw error
    }
  },
})
