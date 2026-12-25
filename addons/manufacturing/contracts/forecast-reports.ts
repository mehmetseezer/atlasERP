/** Satış tahminleri: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { ForecastDto } from './forecast.ts'

/** İzin: manufacturing.forecast.export. Bütün kayıtlar. */
export const ExportForecasts = defineQuery<Record<string, never>, ForecastDto[]>('manufacturing.export-forecasts.v1')
