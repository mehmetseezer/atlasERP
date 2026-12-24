/**
 * Adaylar: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/lead-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListLeadLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type LeadLinkSource = 'baseTaxOffice' | 'baseUser' | 'contactsPartner'
export interface LeadLinks {
  readonly choices: Readonly<Record<LeadLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'crm.lead.read' } as const

export function leadLinkQueryHandlers(links: LeadLinks) {
  const choices: QueryHandlerRegistration<{ source: LeadLinkSource }, LinkOption[]> = {
    query: ListLeadLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseTaxOffice|baseUser|contactsPartner)$/ }) ?? ''
      r.done()
      return { source: source as LeadLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
