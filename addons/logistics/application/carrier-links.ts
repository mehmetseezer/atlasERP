/**
 * Nakliyeciler: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/carrier-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListCarrierLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type CarrierLinkSource = 'contactsPartner'
export interface CarrierLinks {
  readonly choices: Readonly<Record<CarrierLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'logistics.carrier.read' } as const

export function carrierLinkQueryHandlers(links: CarrierLinks) {
  const choices: QueryHandlerRegistration<{ source: CarrierLinkSource }, LinkOption[]> = {
    query: ListCarrierLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(contactsPartner)$/ }) ?? ''
      r.done()
      return { source: source as CarrierLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
