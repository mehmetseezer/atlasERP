/**
 * Satış tahminleri: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/forecast-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListForecastLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type ForecastLinkSource = 'productVariant' | 'stockWarehouse'
export interface ForecastLinks {
  readonly choices: Readonly<Record<ForecastLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'manufacturing.forecast.read' } as const

export function forecastLinkQueryHandlers(links: ForecastLinks) {
  const choices: QueryHandlerRegistration<{ source: ForecastLinkSource }, LinkOption[]> = {
    query: ListForecastLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(productVariant|stockWarehouse)$/ }) ?? ''
      r.done()
      return { source: source as ForecastLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
