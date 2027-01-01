/**
 * Taşıma işleri: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/order-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListOrderLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type OrderLinkSource = 'contactsPartner' | 'baseUser' | 'financeInvoice'
export interface OrderLinks {
  readonly choices: Readonly<Record<OrderLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'logistics.order.read' } as const

export function orderLinkQueryHandlers(links: OrderLinks) {
  const choices: QueryHandlerRegistration<{ source: OrderLinkSource }, LinkOption[]> = {
    query: ListOrderLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(contactsPartner|baseUser|financeInvoice)$/ }) ?? ''
      r.done()
      return { source: source as OrderLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
