/** Kalite kurallarının başka modüllerden okuduğu bilgiler ve verdiği işler. stock ve manufacturing isteğe bağlıdır. */
import { AuthorizationError, ValidationError, __ } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import { GetCompany } from '@atlas/addon-base/contracts'
import { ListWorkcenters } from '@atlas/addon-manufacturing/contracts'
import { GetCategory, GetProduct } from '@atlas/addon-product/contracts'
import { ListWarehouses, MoveToQuarantine, ReleaseFromQuarantine, ScrapFromQuarantine } from '@atlas/addon-stock/contracts'
import type { QualityServices } from '../../application/deps.ts'

export interface Buses {
  readonly queries: QueryBus
  readonly commands: CommandBus
  ready(module: 'stock' | 'manufacturing'): boolean
}

const label = (d: { readonly id: string; readonly code: string; readonly name: string }) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id })
const MOVES = { hold: MoveToQuarantine, release: ReleaseFromQuarantine, scrap: ScrapFromQuarantine }

/** Stokun satır hataları kalite ekranında karşılık bulmaz; metinleri mesaj olarak gösterilir. */
async function asked<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof AuthorizationError)
      throw new AuthorizationError(__('Karar karantinadaki malı hareket ettirir; rolünüzde karantina hareketi (stock.quarantine.post) izni de olmalı. {message}', { message: error.message }), { cause: error })
    if (error instanceof ValidationError && error.issues.length) throw new ValidationError(error.issues.map((i) => i.message).join(' '), [])
    throw error
  }
}

export const qualityServices = (bus: () => Buses): QualityServices => ({
  stock: () =>
    bus().ready('stock')
      ? {
          warehouses: async () => (await bus().queries.ask(ListWarehouses, { activeOnly: true })).map(label),
          move: (step, source, { warehouseId, date, ...line }) =>
            asked(async () => {
              const done = await bus().commands.dispatch<unknown, { readonly value?: string }>(MOVES[step] as never, { source, warehouseId, date, lines: [line] })
              return done.value === undefined ? {} : { value: done.value }
            }),
        }
      : undefined,
  workcenters: () => (bus().ready('manufacturing') ? { list: async () => (await bus().queries.ask(ListWorkcenters, {})).filter((d) => d.status !== 'closed').map(label) } : undefined),
  async letterhead() {
    const c = await bus().queries.ask(GetCompany, {})
    const facts = [
      { label: __('Vergi dairesi / no'), value: `${c.taxOffice} ${c.taxNumber}`.trim() },
      { label: __('Telefon'), value: c.phone },
      { label: __('E-posta'), value: c.email },
    ]
    return { name: c.legalName, address: c.address, logoUrl: c.logoUrl, facts: facts.filter((f) => f.value) }
  },
  async product(variantId) {
    const { templateId, categoryId, tracking } = await bus().queries.ask(GetProduct, { variantId })
    return { templateId, categoryId, tracking }
  },
  async categories(categoryId) {
    const path: string[] = []
    for (let id = categoryId; id && !path.includes(id); id = (await bus().queries.ask(GetCategory, { id })).parentId) path.push(id)
    return path
  },
})
