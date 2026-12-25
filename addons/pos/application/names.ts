/** Mağaza, kasa ve kasiyer adları: vardiya ve fiş listeleri, kullanıcı listesini görme izni istemeden bunları gösterir. */
import type { QueryHandlerRegistration } from '@atlas/sdk'
import { ListPosNames } from '../contracts/index.ts'
import type { Choice, PosDeps } from './deps.ts'

type Names = { readonly stores: readonly Choice[]; readonly registers: readonly Choice[]; readonly cashiers: readonly Choice[] }

export const listNames = ({ t }: PosDeps): QueryHandlerRegistration<Record<string, never>, Names> => ({
  query: ListPosNames,
  access: { permission: 'pos.workspace.read' },
  async handle() {
    const [stores, registers, cashiers] = await Promise.all([
      t.stores.find({}, { orderBy: [['name', 'asc']] }),
      t.registers.find({}, { orderBy: [['name', 'asc']] }),
      t.cashiers.find({}, { orderBy: [['user_name', 'asc']] }),
    ])
    const label = (d: { id: string; name: string }): Choice => ({ value: d.id, label: d.name })
    return { stores: stores.map(label), registers: registers.map(label), cashiers: [...new Map(cashiers.map((c) => [c.user_id, { value: c.user_id, label: c.user_name }])).values()] }
  },
})
