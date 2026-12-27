/** Sabit kıymetler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import {
  defineCommand,
  definePanelSlot,
  defineQuery,
  type CustomFieldDefinition,
  type CustomFieldValues,
  type PageRequest,
  type PageResult,
  type StateTone,
} from '@atlas/sdk'

/** Amortisman yöntemi seçenekleri */
export const AssetMethodOptions = translated([
  { value: 'straight', label: 'Normal' },
  { value: 'declining', label: 'Azalan bakiyeler' },
] as const)
export type AssetMethod = (typeof AssetMethodOptions)[number]['value']

export interface AssetDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly classId: string
  readonly acquisitionDate: string
  readonly inServiceDate: string | null
  readonly acquisitionCost: string
  readonly salvageValue: string | null
  readonly costAdjustment: string | null
  readonly accumulatedAdjustment: string | null
  readonly usefulLifeMonths: number | null
  readonly method: AssetMethod | null
  readonly isPassengerCar: boolean
  readonly prorata: boolean
  readonly locationId: string | null
  readonly custodianUserId: string | null
  readonly costCenter: string
  readonly serialNo: string
  readonly barcode: string
  readonly vendorBillId: string | null
  readonly warrantyUntil: string | null
  readonly notes: string
  readonly status: AssetStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface AssetInput {
  readonly code: string
  readonly name: string
  readonly classId: string
  readonly acquisitionDate: string
  readonly inServiceDate?: string
  readonly acquisitionCost: string
  readonly salvageValue?: string
  readonly usefulLifeMonths?: number
  readonly method?: AssetMethod
  readonly isPassengerCar?: boolean
  readonly prorata?: boolean
  readonly locationId?: string
  readonly custodianUserId?: string
  readonly costCenter?: string
  readonly serialNo?: string
  readonly barcode?: string
  readonly vendorBillId?: string
  readonly warrantyUntil?: string
  readonly notes?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: assets.asset.read */
export const ListAssets = defineQuery<Record<string, never>, AssetDto[]>('assets.list-assets.v1')
/** İzin: assets.asset.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageAssets = defineQuery<{ readonly grid: PageRequest }, PageResult<AssetDto>>('assets.page-assets.v1')
/** İzin: assets.asset.read */
export const GetAsset = defineQuery<{ readonly id: string }, AssetDto>('assets.get-asset.v1')
export interface AssetFilter {
  readonly classId?: string
  readonly status?: AssetStatus
  /** Kod, ad ya da seri numarasında geçen metin */
  readonly text?: string
}
/** İzin: assets.asset.read. Başka modüllerin (bakım, filo) kıymet seçimi için süzülmüş liste. */
export const FindAssets = defineQuery<AssetFilter, AssetDto[]>('assets.find-assets.v1')

export interface DepreciationLineDto {
  /** YYYY-AA */
  readonly period: string
  readonly amount: string
  readonly accumulated: string
  readonly bookValue: string
  readonly status: 'planned' | 'posted'
}
/** İzin: assets.asset.read. Kartın amortisman tablosu, dönem sırasıyla. */
export const GetAssetSchedule = defineQuery<{ readonly id: string }, DepreciationLineDto[]>('assets.get-asset-schedule.v1')
/** İzin: assets.asset.create */
export const CreateAsset = defineCommand<AssetInput, AssetDto>('assets.create-asset.v1')
/** İzin: assets.asset.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateAsset = defineCommand<
  AssetInput & { readonly id: string; readonly version: number },
  AssetDto
>('assets.update-asset.v1')
/** İzin: assets.asset.delete */
export const DeleteAsset = defineCommand<{ readonly id: string }, void>('assets.delete-asset.v1')

/** Son iki durumun düğmesi yoktur: amortisman bitince çalıştırma, elden çıkarmada elden çıkarma kaydı geçirir. */
export type AssetStatus = 'draft' | 'in_service' | 'fully_depreciated' | 'disposed'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const AssetMachine = translated({
  initial: 'draft',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['draft', 'in_service', 'fully_depreciated'],
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'in_service', label: 'Kullanımda', tone: 'success' },
    { id: 'fully_depreciated', label: 'Amortismanı bitti' },
    { id: 'disposed', label: 'Elden çıkarıldı' },
  ],
  transitions: [
    { id: 'commission', label: 'Kullanıma al', from: ['draft'], to: 'in_service', group: 'Süreç' },
  ],
} as const satisfies {
  initial: AssetStatus
  editable: readonly AssetStatus[]
  states: ReadonlyArray<{ id: AssetStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly AssetStatus[]; to: AssetStatus; group: string }>
})

/** İzin: assets.asset.commission. Kullanıma al: draft → in_service */
export const CommissionAsset = defineCommand<{ readonly id: string; readonly version: number }, AssetDto>(
  'assets.commission-asset.v1'
)
/** İzin: assets.asset.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListAssetLinkChoices = defineQuery<
  { readonly source: 'baseUser' | 'financeVendorBill' },
  Array<{ readonly value: string; readonly label: string }>
>('assets.list-asset-link-choices.v1')
/** İzin: assets.asset.read. Bağlı kayıtlardan okunan bilgiler; görme izni olmayan bağlantı atlanır. */
export const GetAssetLinked = defineQuery<{ readonly id: string }, Array<{ readonly label: string; readonly value: string }>>(
  'assets.get-asset-linked.v1'
)
/** Sabit kıymet ekranında başka modüllerin paneli. */
export const AssetPanel = definePanelSlot<{ readonly assetId: string; readonly status: string }>(
  'assets.asset-panel'
)
export interface AssetTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: assets.asset.read. Kaydın geçmişi, en yeni önce. */
export const GetAssetTimeline = defineQuery<{ readonly id: string }, AssetTimelineItem[]>('assets.get-asset-timeline.v1')
/** İzin: assets.asset.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetAssetCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'assets.get-asset-custom-fields.v1'
)
