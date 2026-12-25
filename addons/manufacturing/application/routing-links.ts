/**
 * Rotalar: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/routing-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListRoutingLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type RoutingLinkSource = 'productVariant'
export interface RoutingLinks {
  readonly choices: Readonly<Record<RoutingLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'manufacturing.routing.read' } as const

export function routingLinkQueryHandlers(links: RoutingLinks) {
  const choices: QueryHandlerRegistration<{ source: RoutingLinkSource }, LinkOption[]> = {
    query: ListRoutingLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(productVariant)$/ }) ?? ''
      r.done()
      return { source: source as RoutingLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
