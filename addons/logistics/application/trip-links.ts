/**
 * Seferler: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/trip-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListTripLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type TripLinkSource = 'fleetVehicle' | 'fleetDriver' | 'baseUser' | 'financeVendorBill'
export interface TripLinks {
  readonly choices: Readonly<Record<TripLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'logistics.trip.read' } as const

export function tripLinkQueryHandlers(links: TripLinks) {
  const choices: QueryHandlerRegistration<{ source: TripLinkSource }, LinkOption[]> = {
    query: ListTripLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(fleetVehicle|fleetDriver|baseUser|financeVendorBill)$/ }) ?? ''
      r.done()
      return { source: source as TripLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
