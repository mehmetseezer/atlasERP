/** Satış tahminleri sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'
import type { ForecastLineDto, ForecastLineInput } from './forecast-line.ts'

export interface ForecastDto {
  readonly id: string
  readonly variantId: string
  readonly warehouseId: string
  readonly active: boolean
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ForecastInput {
  readonly variantId: string
  readonly warehouseId: string
  readonly active?: boolean
  readonly notes?: string
}

/** Satırlarıyla birlikte kayıt */
export interface ForecastDetailDto extends ForecastDto {
  readonly lines: readonly ForecastLineDto[]
}

/** Belge bütün satırlarıyla kaydedilir: listede olmayan satır silinir. */
export interface ForecastDocumentInput extends ForecastInput {
  readonly lines: readonly ForecastLineInput[]
}

/** İzin: manufacturing.forecast.read */
export const ListForecasts = defineQuery<Record<string, never>, ForecastDto[]>('manufacturing.list-forecasts.v1')
/** İzin: manufacturing.forecast.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageForecasts = defineQuery<{ readonly grid: PageRequest }, PageResult<ForecastDto>>('manufacturing.page-forecasts.v1')
/** İzin: manufacturing.forecast.read */
export const GetForecast = defineQuery<{ readonly id: string }, ForecastDetailDto>('manufacturing.get-forecast.v1')
/** İzin: manufacturing.forecast.create */
export const CreateForecast = defineCommand<ForecastDocumentInput, ForecastDetailDto>('manufacturing.create-forecast.v1')
/** İzin: manufacturing.forecast.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateForecast = defineCommand<
  ForecastDocumentInput & { readonly id: string; readonly version: number },
  ForecastDetailDto
>('manufacturing.update-forecast.v1')
/** İzin: manufacturing.forecast.delete */
export const DeleteForecast = defineCommand<{ readonly id: string }, void>('manufacturing.delete-forecast.v1')
/** İzin: manufacturing.forecast.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListForecastLinkChoices = defineQuery<
  { readonly source: 'productVariant' | 'stockWarehouse' },
  Array<{ readonly value: string; readonly label: string }>
>('manufacturing.list-forecast-link-choices.v1')
