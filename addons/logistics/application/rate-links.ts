/**
 * Hat fiyatları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/rate-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListRateLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type RateLinkSource = 'contactsPartner'
export interface RateLinks {
  readonly choices: Readonly<Record<RateLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'logistics.rate.read' } as const

export function rateLinkQueryHandlers(links: RateLinks) {
  const choices: QueryHandlerRegistration<{ source: RateLinkSource }, LinkOption[]> = {
    query: ListRateLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(contactsPartner)$/ }) ?? ''
      r.done()
      return { source: source as RateLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
