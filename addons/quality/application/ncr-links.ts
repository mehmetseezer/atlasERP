/**
 * Uygunsuzluklar: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/ncr-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListNcrLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type NcrLinkSource = 'productVariant' | 'contactsPartner' | 'baseUser'
export interface NcrLinks {
  readonly choices: Readonly<Record<NcrLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'quality.ncr.read' } as const

export function ncrLinkQueryHandlers(links: NcrLinks) {
  const choices: QueryHandlerRegistration<{ source: NcrLinkSource }, LinkOption[]> = {
    query: ListNcrLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(productVariant|contactsPartner|baseUser)$/ }) ?? ''
      r.done()
      return { source: source as NcrLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
