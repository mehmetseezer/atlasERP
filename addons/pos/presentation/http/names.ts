/** Mağaza, kasa ve kasiyer adları; çalışma alanını göremeyen kullanıcıda adlar boş kalır, liste yine açılır. */
import { AuthorizationError } from '@atlas/kernel'
import type { HttpRequestContext } from '@atlas/sdk'
import { ListPosNames } from '../../contracts/index.ts'

export const posNames = (ctx: HttpRequestContext) =>
  ctx.queries.ask(ListPosNames, {}).catch((error: unknown) => {
    if (error instanceof AuthorizationError) return { stores: [], registers: [], cashiers: [] }
    throw error
  })
