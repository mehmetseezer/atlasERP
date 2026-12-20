/** Değerleme ekranları (Modül Kitapçığı stock, "Ekranlar" > Değerleme): stok değerleme ve maliyet kapanışı. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { AccountRole } from './events/valuation-posted.v1.ts'

export interface ValuationEntryDto {
  readonly id: string
  readonly date: string
  readonly moveId: string
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly qty: string
  readonly value: string
  readonly accountRole: AccountRole
  readonly reason: string
  readonly transferId: string | null
  readonly posted: boolean
}

export interface ValuationListDto {
  readonly from: string
  readonly to: string
  readonly currencyCode: string
  readonly rows: readonly ValuationEntryDto[]
  readonly totals: ReadonlyArray<{ readonly accountRole: AccountRole; readonly value: string }>
}

export interface CostClosingDto {
  readonly id: string
  readonly period: string
  readonly periodEnd: string
  readonly totalValue: string
  readonly warehouses: ReadonlyArray<{ readonly warehouseId: string; readonly warehouseCode: string; readonly value: string }>
  readonly closedBy: string | null
  readonly closedAt: string
}

/** İzin: stock.valuation.read. Varsayılan dönem bu ayın başından bugüne. */
export const ListValuations = defineQuery<{ readonly from?: string; readonly to?: string; readonly accountRole?: AccountRole }, ValuationListDto>(
  'stock.list-valuations.v1'
)
/** İzin: stock.valuation.read */
export const ListCostClosings = defineQuery<Record<string, never>, CostClosingDto[]>('stock.list-cost-closings.v1')
/**
 * İzin: stock.valuation.close. Bitmiş bir ayın sonundaki stok değerini depo bazında kaydeder.
 * Aylar sırayla kapanır; kapanmış ay yeniden kapanmaz.
 */
export const CloseCostPeriod = defineCommand<{ readonly period: string }, CostClosingDto>('stock.close-cost-period.v1')
