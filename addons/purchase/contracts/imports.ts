/** İthalat dosyası: siparişlerin kabul edilen malına navlun, gümrük ve benzeri masrafların dağıtılması. */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export const IMPORT_COST_KINDS = ['freight', 'customs', 'insurance', 'brokerage', 'storage', 'other'] as const
export type ImportCostKindDto = (typeof IMPORT_COST_KINDS)[number]
export const IMPORT_COST_BASES = ['value', 'qty', 'weight'] as const
export type ImportCostBasisDto = (typeof IMPORT_COST_BASES)[number]
export type ImportFileStatusDto = 'open' | 'allocated'

export interface ImportFileInput {
  readonly title: string
  /** Konşimento, CMR ya da AWB no */
  readonly transportNo?: string
  /** Gümrük beyannamesi */
  readonly declarationNo?: string
  readonly declarationDate?: string
  readonly arrivalDate?: string
  readonly notes?: string
}
export interface ImportFileDto {
  readonly id: string
  readonly number: string
  readonly title: string
  readonly status: ImportFileStatusDto
  readonly transportNo: string
  readonly declarationNo: string
  readonly declarationDate: string | null
  readonly arrivalDate: string | null
  readonly notes: string
  readonly allocatedAt: string | null
  /** Dağıtılan masrafın stokta kalan ve tüketilmiş mala düşen kısmı, yerel para */
  readonly inventoryValue: string
  readonly varianceValue: string
  readonly version: number
  readonly createdAt: string
}
export interface ImportLineDto {
  readonly id: string
  readonly orderId: string
  readonly orderNo: string
  readonly supplierName: string
  readonly variantId: string
  readonly variantCode: string
  readonly description: string
  readonly uomCode: string
  readonly qty: string
  /** Dosyaya alınabilecek en çok miktar: kabul edilen − başka dosyalardaki */
  readonly available: string
  readonly weight: string | null
  /** Malın bedeli ve düşen masraf payı, yerel para; açık dosyada pay önizlemedir */
  readonly goodsValue: string
  readonly share: string
  /** Masraf dahil birim maliyet, ölçek 4 */
  readonly landedUnitCost: string
}
export interface ImportCostDto {
  readonly id: string
  readonly kind: ImportCostKindDto
  readonly basis: ImportCostBasisDto
  readonly description: string
  readonly supplierId: string | null
  readonly supplierName: string
  readonly documentNo: string
  readonly currencyCode: string
  readonly amount: string
  readonly rate: string
  readonly amountLocal: string
}
export interface ImportFileDetailDto extends ImportFileDto {
  readonly lines: readonly ImportLineDto[]
  readonly costs: readonly ImportCostDto[]
  readonly goodsTotal: string
  readonly costTotal: string
  /** Dağıtımın önündeki engel; yoksa boş */
  readonly problem: string
}
export interface ImportCostInput {
  readonly kind: ImportCostKindDto
  readonly basis: ImportCostBasisDto
  readonly description?: string
  readonly supplierId?: string
  readonly documentNo?: string
  readonly currencyCode: string
  /** KDV hariç */
  readonly amount: string
  /** 1 birimin TL karşılığı; boşsa bugünün kuru */
  readonly rate?: string
}
type Ref = { readonly id: string; readonly version: number }

/** İzin: purchase.import.read */
export const PageImportFiles = defineQuery<{ readonly grid: PageRequest }, PageResult<ImportFileDto>>('purchase.page-import-files.v1')
/** İzin: purchase.import.read */
export const GetImportFile = defineQuery<{ readonly id: string }, ImportFileDetailDto>('purchase.get-import-file.v1')
/** İzin: purchase.import.manage. Stoka kabul edilmiş ve başka dosyaya alınmamış malı olan, kullanıcının görebildiği siparişler. */
export const ListImportOrders = defineQuery<Record<string, never>, ReadonlyArray<{ readonly id: string; readonly number: string; readonly supplierName: string }>>('purchase.list-import-orders.v1')
/** İzin: purchase.import.manage */
export const CreateImportFile = defineCommand<ImportFileInput, ImportFileDetailDto>('purchase.create-import-file.v1')
/** İzin: purchase.import.manage. `lines` verilirse satırların miktar ve ağırlığı da yazılır. */
export const UpdateImportFile = defineCommand<
  ImportFileInput & Ref & { readonly lines?: ReadonlyArray<{ readonly id: string; readonly qty: string; readonly weight?: string }> },
  ImportFileDetailDto
>('purchase.update-import-file.v1')
/** İzin: purchase.import.manage. Dağıtılmış dosya silinmez. */
export const DeleteImportFile = defineCommand<{ readonly id: string }, void>('purchase.delete-import-file.v1')
/** İzin: purchase.import.manage. Siparişin alınabilecek bütün satırlarını ekler. */
export const AddImportOrder = defineCommand<{ readonly id: string; readonly orderId: string }, ImportFileDetailDto>('purchase.add-import-order.v1')
/** İzin: purchase.import.manage */
export const RemoveImportLine = defineCommand<{ readonly id: string; readonly lineId: string }, ImportFileDetailDto>('purchase.remove-import-line.v1')
/** İzin: purchase.import.manage */
export const AddImportCost = defineCommand<ImportCostInput & { readonly id: string }, ImportFileDetailDto>('purchase.add-import-cost.v1')
/** İzin: purchase.import.manage */
export const RemoveImportCost = defineCommand<{ readonly id: string; readonly costId: string }, ImportFileDetailDto>('purchase.remove-import-cost.v1')
/** İzin: purchase.import.allocate ve stock.order.request. Masrafları malın stok maliyetine ekler. */
export const AllocateImportFile = defineCommand<Ref, ImportFileDetailDto>('purchase.allocate-import-file.v1')
/** İzin: purchase.import.allocate ve stock.order.request. Dağıtımı geri alır; dosya yeniden düzenlenebilir. */
export const UndoImportAllocation = defineCommand<Ref, ImportFileDetailDto>('purchase.undo-import-allocation.v1')
