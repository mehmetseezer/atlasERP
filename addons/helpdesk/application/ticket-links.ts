/**
 * Biletler: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/ticket-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListTicketLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type TicketLinkSource = 'contactsPartner' | 'baseUser'
export interface TicketLinks {
  readonly choices: Readonly<Record<TicketLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'helpdesk.ticket.read' } as const

export function ticketLinkQueryHandlers(links: TicketLinks) {
  const choices: QueryHandlerRegistration<{ source: TicketLinkSource }, LinkOption[]> = {
    query: ListTicketLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(contactsPartner|baseUser)$/ }) ?? ''
      r.done()
      return { source: source as TicketLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
