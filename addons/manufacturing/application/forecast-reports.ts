/**
 * Satış tahminleri: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportForecasts,
  type ForecastDto,
} from '../contracts/index.ts'
import { toForecast, type ForecastRow } from './forecast.ts'

const EXPORT = { permission: 'manufacturing.forecast.export' } as const

export function forecastReportQueryHandlers(table: ScopedTable<ForecastRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, ForecastDto[]> = {
    query: ExportForecasts,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toForecast)
    },
  }
  return [all]
}
