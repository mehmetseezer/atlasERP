/** Kuralların başka modüllerden beklediği işler; infrastructure/adapters/services.ts bağlar. */
import type { MaintenanceTables } from './tables.ts'

export interface Choice {
  readonly value: string
  readonly label: string
}
/** Bakım iş emri; stok hareketinde kaynak belge */
export interface OrderRef {
  readonly id: string
  readonly number: string
}
export interface StockIssue {
  readonly partId: string
  readonly variantId: string
  readonly warehouseId: string
  readonly date: string
  readonly qty: string
}
/** stock kuruluysa parça stoktan düşer (ADR-0027) */
export interface PartStock {
  products(): Promise<Choice[]>
  warehouses(): Promise<Choice[]>
  issue(order: OrderRef, input: StockIssue): Promise<{ readonly transferNo: string; readonly value: string }>
  takeBack(order: OrderRef, input: StockIssue & { readonly unitCost: string; readonly lot?: string }): Promise<{ readonly transferNo: string }>
}
export type WorkcenterState = 'active' | 'down' | 'maintenance'
/** manufacturing kuruluysa ekipmanın iş merkezi (ADR-0025) */
export interface Workcenters {
  list(): Promise<Choice[]>
  /** Kapalı iş merkezinde null */
  state(id: string): Promise<WorkcenterState | null>
  move(id: string, to: WorkcenterState, reason: string): Promise<void>
}
export interface MaintenanceServices {
  /** Kurulu değilse undefined */
  stock(): PartStock | undefined
  workcenters(): Workcenters | undefined
  assets(): { list(): Promise<Choice[]> } | undefined
  colleagues(): Promise<ReadonlyMap<string, string>>
}
export interface MaintenanceDeps {
  readonly t: MaintenanceTables
  readonly s: MaintenanceServices
}
