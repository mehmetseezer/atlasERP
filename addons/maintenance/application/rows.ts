/** İş emrinin uygulama kayıtları, ekipman duruşları ve kuralların başka modüllerden beklediği işler. */
import type { MaintenanceTables } from './tables.ts'

/** Ekipmanın durduğu aralık. Bir ekipmanın aynı anda tek açık duruşu vardır. */
export type DowntimeRow = {
  id: string
  company_id: string
  equipment_id: string
  /** breakdown: arıza · maintenance: planlı bakım */
  kind: string
  reason: string
  /** Duruşu bitirecek iş emri; elle işaretlemede boş */
  work_order_id: string | null
  started_at: string
  ended_at: string | null
}

/** Kontrol listesinin iş emri açılırken alınan kopyası ve cevabı */
export type WorkOrderCheckRow = {
  id: string
  company_id: string
  work_order_id: string
  sequence: number
  question: string
  kind: string
  mandatory: number
  unit: string
  min_value: string | null
  max_value: string | null
  answer: string
  note: string
  answered_by: string | null
  answered_at: string | null
}

export type WorkOrderPartRow = {
  id: string
  company_id: string
  work_order_id: string
  sequence: number
  /** Stok ürünü; stok dışı parçada boş */
  variant_id: string
  part_name: string
  planned_qty: string
  issued_qty: string
  /** Kullanılan miktarın maliyeti */
  value: string
  warehouse_id: string
  transfer_no: string
}

export type WorkOrderLaborRow = {
  id: string
  company_id: string
  work_order_id: string
  user_id: string
  worked_on: string
  minutes: number
  hourly_cost: string
  cost: string
  note: string
  created_at: string
}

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
/** stock kuruluysa parça stoktan düşer (ADR-0026) */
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
