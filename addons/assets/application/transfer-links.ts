/**
 * Kıymet transferleri: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/transfer-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListTransferLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type TransferLinkSource = 'baseUser'
export interface TransferLinks {
  readonly choices: Readonly<Record<TransferLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'assets.transfer.read' } as const

export function transferLinkQueryHandlers(links: TransferLinks) {
  const choices: QueryHandlerRegistration<{ source: TransferLinkSource }, LinkOption[]> = {
    query: ListTransferLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as TransferLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
