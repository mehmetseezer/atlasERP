/** Lot ve seriler (Modül Kitapçığı stock, "Ekranlar": Stok > Lot ve seriler; "Özel alanlar": lot). */
import { defineCommand, defineQuery, type CustomFieldDefinition, type CustomFieldValues } from '@atlas/sdk'

export interface LotSummaryDto {
  readonly id: string
  readonly code: string
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly uomCode: string
  readonly isSerial: boolean
  readonly expiryDate: string | null
  readonly productionDate: string | null
  readonly supplierLot: string
  /** Depolardaki eldeki miktar, ölçek 3 */
  readonly qty: string
  readonly createdAt: string
}

export interface LotDetailDto extends LotSummaryDto {
  readonly quants: ReadonlyArray<{ readonly warehouseId: string; readonly locationPath: string; readonly ownerId: string | null; readonly qty: string; readonly reservedQty: string }>
  readonly moves: ReadonlyArray<{ readonly id: string; readonly date: string; readonly qty: string; readonly from: string; readonly to: string; readonly reason: string; readonly transferId: string | null }>
  readonly custom: { readonly definitions: CustomFieldDefinition[]; readonly values: CustomFieldValues }
}

/** İzin: stock.move.read. En yeni 500 lot; `inStock` yalnızca eldeki miktarı olanlar. */
export const ListLotsOverview = defineQuery<
  { readonly search?: string; readonly variantId?: string; readonly inStock?: boolean },
  LotSummaryDto[]
>('stock.list-lots-overview.v1')
/** İzin: stock.move.read */
export const GetLot = defineQuery<{ readonly id: string }, LotDetailDto>('stock.get-lot.v1')
/** İzin: stock.warehouse.manage. Lotun ek bilgileri (özel alanlar). */
export const SaveLotCustomFields = defineCommand<{ readonly id: string; readonly custom: Record<string, unknown> }, LotDetailDto>(
  'stock.save-lot-custom-fields.v1'
)
