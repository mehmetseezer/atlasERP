/**
 * Hasar ve eksik mal: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/claim-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListClaimLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type ClaimLinkSource = 'baseUser' | 'financeInvoice'
export interface ClaimLinks {
  readonly choices: Readonly<Record<ClaimLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'logistics.claim.read' } as const

export function claimLinkQueryHandlers(links: ClaimLinks) {
  const choices: QueryHandlerRegistration<{ source: ClaimLinkSource }, LinkOption[]> = {
    query: ListClaimLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser|financeInvoice)$/ }) ?? ''
      r.done()
      return { source: source as ClaimLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
