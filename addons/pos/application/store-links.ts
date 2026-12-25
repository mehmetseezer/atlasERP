/**
 * Mağazalar: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/store-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListStoreLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type StoreLinkSource = 'stockWarehouse' | 'productPricelist' | 'contactsPartner' | 'baseUser'
export interface StoreLinks {
  readonly choices: Readonly<Record<StoreLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'pos.store.read' } as const

export function storeLinkQueryHandlers(links: StoreLinks) {
  const choices: QueryHandlerRegistration<{ source: StoreLinkSource }, LinkOption[]> = {
    query: ListStoreLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(stockWarehouse|productPricelist|contactsPartner|baseUser)$/ }) ?? ''
      r.done()
      return { source: source as StoreLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
