/** Filo kurallarının başka modüllerden beklediği işler; infrastructure/adapters/services.ts bağlar. */
import type { OutsideSource } from '../contracts/index.ts'
import type { FleetTables } from './tables.ts'

export interface Choice {
  readonly value: string
  readonly label: string
}
export interface BillDraft {
  readonly source: { readonly type: 'fleet.fuel-log' | 'fleet.service'; readonly id: string }
  readonly idempotencyKey: string
  readonly partnerId: string
  readonly date: string
  readonly description: string
  /** KDV dahil */
  readonly gross: string
  readonly vatRate: number
  readonly notes: string
}
export interface FleetServices {
  /** Seçim listesi; modül kurulu değilse undefined */
  choices(source: OutsideSource): (() => Promise<Choice[]>) | undefined
  /** Departmanın masraf merkezi; hr kurulu değilse ya da tanımsızsa boş */
  costCenter(departmentId: string): Promise<string>
  /** finance kurulu değilse undefined */
  bills(): { draft(bill: BillDraft): Promise<string>; exists(id: string): Promise<boolean> } | undefined
}
export interface FleetDeps {
  readonly t: FleetTables
  readonly s: FleetServices
}
