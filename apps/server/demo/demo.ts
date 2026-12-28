/** Senaryoların elindeki her şey: uygulama ve kurulumda açılan ana kayıtlar. */
import type { Catalog } from './setup/catalog.ts'
import type { Company } from './setup/company.ts'
import type { Partners } from './setup/partners.ts'
import type { World } from './world.ts'

export interface Demo {
  readonly w: World
  readonly company: Company
  readonly partners: Partners
  readonly catalog: Catalog
}
