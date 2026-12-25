/** Panel satırlarında kişi adı; kullanıcıları görme izni olmayan kullanıcıda ad boş kalır. */
import { AuthorizationError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { ListUsers } from '@atlas/addon-base/contracts'

export async function userNames(queries: QueryBus): Promise<(id: string) => string> {
  try {
    const names = new Map((await queries.ask(ListUsers, { includeInactive: true })).map((u) => [u.id, u.name]))
    return (id) => names.get(id) ?? ''
  } catch (error) {
    if (error instanceof AuthorizationError) return () => ''
    throw error
  }
}
