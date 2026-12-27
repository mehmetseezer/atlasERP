/** Filonun elle yazılan sorgu ve komutları: plakayla araç, satıcı faturası, günlük iş, çalışma alanı ve raporlar. */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { VehicleDto } from './vehicle.ts'

/** İzin: fleet.vehicle.read. Plaka boşluklu ya da küçük harfle verilebilir; araç yoksa null. */
export const GetVehicleByPlate = defineQuery<{ readonly plate: string }, VehicleDto | null>('fleet.get-vehicle-by-plate.v1')
/** İzin: fleet.vehicle.read. Kullanımdaki araçlar, plakaya göre. */
export const ListActiveVehicles = defineQuery<Record<string, never>, VehicleDto[]>('fleet.list-active-vehicles.v1')

export type OutsideSource = 'partner' | 'employee' | 'department' | 'asset'
export interface OutsideChoicesDto {
  readonly installed: boolean
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>
}
/** İzin: fleet.vehicle.read. Kurulu isteğe bağlı modülün seçim listesi. */
export const ListOutsideChoices = defineQuery<{ readonly source: OutsideSource }, OutsideChoicesDto>('fleet.list-outside-choices.v1')

export type BillableSource = 'fuel-log' | 'service'
/** İzin: fleet.bill.create ve finance.vendor-bill.create. Yakıt ya da servis kaydından satıcı faturası taslağı açar. */
export const CreateFleetBill = defineCommand<{ readonly source: BillableSource; readonly id: string }, { readonly billId: string }>('fleet.create-bill.v1')

export interface DailyRunDto {
  readonly reminded: number
  readonly servicesDue: number
  readonly installments: number
}
/** İzin: fleet.compliance.run. Hatırlatmalar ve MTV taksitleri; zamanlanmış iş her sabah çalıştırır. */
export const RunFleetDaily = defineCommand<Record<string, never>, DailyRunDto>('fleet.run-daily.v1')

export interface AttentionDto {
  readonly id: string
  readonly vehicleId: string
  readonly plate: string
  readonly label: string
  readonly date: string | null
  /** Kalan gün; geçmişse eksi, tarih yoksa null */
  readonly daysLeft: number | null
  /** Kalan km; geçmişse eksi, eşik yoksa null */
  readonly kmLeft: number | null
}
export interface FleetOverviewDto {
  /** Kaydı görme izni yoksa null */
  readonly vehicles: { readonly active: number; readonly inService: number } | null
  /** Süresi dolmuş ya da en erken hatırlatma eşiğine girmiş yasal takipler */
  readonly compliance: readonly AttentionDto[] | null
  readonly services: readonly AttentionDto[] | null
  /** Bu ayın yakıt tutarı, TL */
  readonly fuelThisMonth: string | null
  readonly pendingCardLines: number | null
}
/** İzin: fleet.workspace.read */
export const GetFleetOverview = defineQuery<Record<string, never>, FleetOverviewDto>('fleet.get-overview.v1')

export const FleetReportOptions = translated([
  { value: 'cost', label: 'Araç giderleri ve km başı maliyet' },
  { value: 'consumption', label: 'Yakıt tüketimi ve sapma' },
  { value: 'compliance', label: 'Yasal takip durumu' },
  { value: 'drivers', label: 'Sürücü bazında kullanım' },
] as const)
export type FleetReportKind = (typeof FleetReportOptions)[number]['value']
export interface FleetReportDto {
  readonly columns: ReadonlyArray<{ readonly label: string; readonly type: 'text' | 'date' | 'int' | 'decimal' | 'money' }>
  readonly rows: ReadonlyArray<{ readonly vehicleId: string | null; readonly cells: readonly string[] }>
  /** Toplanmayan sütunda boş */
  readonly totals: readonly string[]
  readonly notes: readonly string[]
}
/** İzin: fleet.report.read. `from` ve `to` dahildir. */
export const RunFleetReport = defineQuery<{ readonly kind: FleetReportKind; readonly from: string; readonly to: string }, FleetReportDto>('fleet.run-report.v1')
