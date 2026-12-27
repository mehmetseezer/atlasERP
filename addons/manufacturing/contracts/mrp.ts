/** İhtiyaç planlaması (MRP): çalıştırma, öneriler, kabul ve ihtiyaç profili (Modül Kitapçığı manufacturing, iş kuralı 8). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** `shortfall` eksi stok, `safety` emniyet stoğu, `planned` üst önerinin malzemesi */
export type DemandKind = 'sales' | 'forecast' | 'work_order' | 'planned' | 'reservation' | 'transfer' | 'shortfall' | 'safety'
export type SupplyKind = 'on_hand' | 'work_order' | 'purchase' | 'transfer' | 'planned'

/** `advance`, `postpone`, `decrease` ve `cancel` açık belge içindir */
export const MrpSuggestionKindOptions = translated([
  { value: 'produce', label: 'Üret' },
  { value: 'buy', label: 'Satın al' },
  { value: 'advance', label: 'Öne al' },
  { value: 'postpone', label: 'Ertele' },
  { value: 'decrease', label: 'Azalt' },
  { value: 'cancel', label: 'İptal et' },
] as const)
export type MrpSuggestionKind = (typeof MrpSuggestionKindOptions)[number]['value']

export const MrpSuggestionStatusOptions = translated([
  { value: 'new', label: 'Bekliyor' },
  { value: 'accepted', label: 'Kabul edildi' },
  { value: 'ignored', label: 'Yok sayıldı' },
] as const)
export type MrpSuggestionStatus = (typeof MrpSuggestionStatusOptions)[number]['value']

/** `late` geciken sipariş, `overdue` tarihi geçmiş açık belge; diğerleri öneri üretilemeyen eksiktir */
export type MrpWarningKind = 'late' | 'overdue' | 'manual' | 'no_bom' | 'not_purchasable'
export interface MrpWarningDto {
  readonly kind: MrpWarningKind
  readonly variantId: string
  readonly warehouseId: string
  readonly no: string
  readonly qty: string
  /** İstenen ya da belgedeki tarih */
  readonly date: string
  /** `late`: en erken hazır olacağı tarih */
  readonly ready: string
}

export interface MrpRunDto {
  readonly id: string
  readonly number: string
  readonly trigger: 'manual' | 'nightly'
  /** Yalnızca son çalıştırma `current` */
  readonly status: 'current' | 'superseded'
  readonly runAt: string
  readonly plannedOn: string
  readonly horizonDays: number
  readonly freezeDays: number
  readonly itemCount: number
  readonly produceCount: number
  readonly buyCount: number
  readonly actionCount: number
  readonly lateCount: number
  readonly warnings: readonly MrpWarningDto[]
  /** Liste en çok 200 uyarı taşır */
  readonly warningCount: number
}

export interface MrpDemandRefDto {
  readonly kind: DemandKind
  readonly type: string
  readonly id: string
  readonly no: string
  readonly date: string
  readonly qty: string
}

export interface MrpSuggestionDto {
  readonly id: string
  readonly runNo: string
  readonly kind: MrpSuggestionKind
  readonly variantId: string
  readonly warehouseId: string
  readonly qty: string
  readonly neededDate: string
  readonly startDate: string
  readonly dueDate: string
  readonly delayDays: number
  /** Reçetedeki derinlik; mamul 0 */
  readonly level: number
  readonly order: { readonly type: string; readonly id: string; readonly no: string; readonly date: string; readonly qty: string } | null
  /** Öneriyi doğrudan doğuran talepler */
  readonly demands: readonly MrpDemandRefDto[]
  /** Üst seviyelerden izlenen asıl talepler (sipariş, tahmin, emniyet stoğu) */
  readonly roots: readonly MrpDemandRefDto[]
  readonly status: MrpSuggestionStatus
  readonly result: { readonly type: string; readonly id: string; readonly no: string } | null
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface MrpRequirementDto {
  readonly demand: { readonly kind: DemandKind; readonly type: string; readonly id: string; readonly no: string; readonly date: string } | null
  readonly supply: { readonly kind: SupplyKind; readonly type: string; readonly id: string; readonly no: string; readonly date: string } | null
  readonly qty: string
  readonly delayDays: number
}
export interface MrpProfileDayDto {
  readonly date: string
  readonly incoming: string
  readonly outgoing: string
  /** Gün sonundaki öngörülen stok */
  readonly balance: string
}
export interface MrpProfileDto {
  readonly run: MrpRunDto | null
  readonly onHand: string
  readonly safetyStock: string
  readonly days: readonly MrpProfileDayDto[]
  readonly requirements: readonly MrpRequirementDto[]
}

/** `planned`: üret ve satın al; `actions`: açık belge değişiklikleri; `late`: ihtiyacına yetişmeyenler */
export type MrpSuggestionGroup = 'planned' | 'produce' | 'buy' | 'actions' | 'late'
export interface MrpSuggestionFilter {
  readonly status?: MrpSuggestionStatus
  readonly group?: MrpSuggestionGroup
}

/** İzin: manufacturing.mrp.run. Önceki çalıştırmanın bekleyen önerileri silinir, yenileri yazılır. */
export const RunMrp = defineCommand<Record<string, never>, MrpRunDto>('manufacturing.run-mrp.v1')
/** İzin: manufacturing.mrp.run. Gece işi çağırır; ayarda kapalıysa çalışmaz. */
export const RunNightlyMrp = defineCommand<Record<string, never>, { readonly ran: boolean }>('manufacturing.run-nightly-mrp.v1')
/**
 * İzin: manufacturing.mrp.accept. Üretim önerisinden iş emri açılır, satın alma önerisi ikmal önerisi olur, iş emri
 * değişikliği uygulanır. Satın alma belgesi buradan değişmez; kabul yalnızca "yapıldı" işaretidir.
 */
export const AcceptMrpSuggestion = defineCommand<
  { readonly id: string; readonly version: number; readonly qty?: string; readonly startDate?: string; readonly dueDate?: string },
  MrpSuggestionDto
>('manufacturing.accept-mrp-suggestion.v1')
/** İzin: manufacturing.mrp.accept. Bekleyenleri olduğu gibi kabul eder; biri kabul edilemezse hiçbiri edilmez. */
export const AcceptMrpSuggestions = defineCommand<{ readonly ids: readonly string[] }, { readonly accepted: number }>('manufacturing.accept-mrp-suggestions.v1')
/** İzin: manufacturing.mrp.accept. Yok sayılan öneri değişmediği sürece sonraki çalıştırmalarda da yok sayılır. */
export const IgnoreMrpSuggestions = defineCommand<{ readonly ids: readonly string[] }, { readonly ignored: number }>('manufacturing.ignore-mrp-suggestions.v1')
/** İzin: manufacturing.mrp.accept. Yok sayılan öneriyi yeniden bekleyene alır. */
export const ReopenMrpSuggestion = defineCommand<{ readonly id: string }, MrpSuggestionDto>('manufacturing.reopen-mrp-suggestion.v1')

/** İzin: manufacturing.mrp.read */
export const PageMrpRuns = defineQuery<{ readonly grid: PageRequest }, PageResult<MrpRunDto>>('manufacturing.page-mrp-runs.v1')
/** İzin: manufacturing.mrp.read. `id` verilmezse son çalıştırma; hiç çalıştırılmadıysa null. */
export const GetMrpRun = defineQuery<{ readonly id?: string }, MrpRunDto | null>('manufacturing.get-mrp-run.v1')
/** İzin: manufacturing.mrp.read */
export const PageMrpSuggestions = defineQuery<MrpSuggestionFilter & { readonly grid: PageRequest }, PageResult<MrpSuggestionDto>>('manufacturing.page-mrp-suggestions.v1')
/** İzin: manufacturing.mrp.read */
export const GetMrpSuggestion = defineQuery<{ readonly id: string }, MrpSuggestionDto>('manufacturing.get-mrp-suggestion.v1')
/** İzin: manufacturing.mrp.read. Bekleyen öneri sayıları (çalışma alanı ve öneri sekmeleri). */
export const CountMrpSuggestions = defineQuery<Record<string, never>, Readonly<Record<MrpSuggestionGroup, number>>>('manufacturing.count-mrp-suggestions.v1')
/** İzin: manufacturing.mrp.read. Ürünün son plandaki talep, arz ve öngörülen stoğu. */
export const GetMrpProfile = defineQuery<{ readonly variantId: string; readonly warehouseId: string }, MrpProfileDto>('manufacturing.get-mrp-profile.v1')
/** İzin: manufacturing.mrp.read. Ürün ve depoların ekranda yazılan adları. */
export const ListMrpLinkChoices = defineQuery<{ readonly source: 'productVariant' | 'stockWarehouse' }, Array<{ readonly value: string; readonly label: string }>>(
  'manufacturing.list-mrp-link-choices.v1'
)
/** İzin: manufacturing.mrp.read. Son plandaki ürün ve depolar. */
export const ListMrpItems = defineQuery<Record<string, never>, ReadonlyArray<{ readonly variantId: string; readonly warehouseId: string }>>('manufacturing.list-mrp-items.v1')
