/**
 * Elden çıkarmalar: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/disposal-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListDisposalLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type DisposalLinkSource = 'financeInvoice'
export interface DisposalLinks {
  readonly choices: Readonly<Record<DisposalLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'assets.disposal.read' } as const

export function disposalLinkQueryHandlers(links: DisposalLinks) {
  const choices: QueryHandlerRegistration<{ source: DisposalLinkSource }, LinkOption[]> = {
    query: ListDisposalLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(financeInvoice)$/ }) ?? ''
      r.done()
      return { source: source as DisposalLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
