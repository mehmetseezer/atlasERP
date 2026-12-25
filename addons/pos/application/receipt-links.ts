/**
 * Fişler: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/receipt-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListReceiptLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type ReceiptLinkSource = 'baseUser' | 'contactsPartner'
export interface ReceiptLinks {
  readonly choices: Readonly<Record<ReceiptLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'pos.receipt.read' } as const

export function receiptLinkQueryHandlers(links: ReceiptLinks) {
  const choices: QueryHandlerRegistration<{ source: ReceiptLinkSource }, LinkOption[]> = {
    query: ListReceiptLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser|contactsPartner)$/ }) ?? ''
      r.done()
      return { source: source as ReceiptLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
