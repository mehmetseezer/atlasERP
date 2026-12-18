/** Uygulama katmanının bağımlılıkları ve ortak yardımcılar. */
import type { References } from './ports/reference.ts'
import type { Units } from './ports/units.ts'
import type { ProductTables } from './rows.ts'

export interface ProductDeps {
  readonly t: ProductTables
  readonly units: Units
  readonly refs: References
}

export const READ = { permission: 'product.product.read' } as const
export const CREATE = { permission: 'product.product.create' } as const
export const UPDATE = { permission: 'product.product.update' } as const
export const SETTINGS = { permission: 'product.settings.manage' } as const
export const PRICE_READ = { permission: 'product.pricelist.read' } as const
export const PRICE_MANAGE = { permission: 'product.pricelist.manage' } as const
export const COST_READ = 'product.cost.read'

/** Boş ya da tanımsız değeri atlayan isteğe bağlı alan. */
export const opt = <K extends string, V>(key: K, value: V | undefined | '') =>
  (value === undefined || value === '' ? {} : { [key]: value }) as Partial<Record<K, V>>
