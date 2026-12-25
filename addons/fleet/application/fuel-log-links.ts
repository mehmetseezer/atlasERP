/**
 * Yakıt kayıtları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/fuel-log-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListFuelLogLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type FuelLogLinkSource = 'baseUser'
export interface FuelLogLinks {
  readonly choices: Readonly<Record<FuelLogLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'fleet.fuel-log.read' } as const

export function fuelLogLinkQueryHandlers(links: FuelLogLinks) {
  const choices: QueryHandlerRegistration<{ source: FuelLogLinkSource }, LinkOption[]> = {
    query: ListFuelLogLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as FuelLogLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
