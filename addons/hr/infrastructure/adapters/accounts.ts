/** Etkin sistem hesapları base modülünden okunur; kullanıcı listesini göremeyen için undefined. */
import { AuthorizationError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { ListUsers } from '@atlas/addon-base/contracts'
import type { AccountSource } from '../../application/journey.ts'

export const accountSource = (queries: () => QueryBus): AccountSource => ({
  async activeUserIds() {
    try {
      return new Set((await queries().ask(ListUsers, {})).filter((u) => u.isActive).map((u) => u.id))
    } catch (error) {
      if (error instanceof AuthorizationError) return undefined
      throw error
    }
  },
})
