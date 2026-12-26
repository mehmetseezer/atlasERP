/**
 * İskonto anlaşmaları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/discount-agreement-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListDiscountAgreementLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type DiscountAgreementLinkSource = 'contactsPartnerGroup' | 'contactsPartner' | 'productCategory' | 'productVariant'
export interface DiscountAgreementLinks {
  readonly choices: Readonly<Record<DiscountAgreementLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'sales.discount-agreement.read' } as const

export function discountAgreementLinkQueryHandlers(links: DiscountAgreementLinks) {
  const choices: QueryHandlerRegistration<{ source: DiscountAgreementLinkSource }, LinkOption[]> = {
    query: ListDiscountAgreementLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(contactsPartnerGroup|contactsPartner|productCategory|productVariant)$/ }) ?? ''
      r.done()
      return { source: source as DiscountAgreementLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
