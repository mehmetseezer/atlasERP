/**
 * SLA politikaları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/sla-policy-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListSlaPolicyLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type SlaPolicyLinkSource = 'contactsPartnerGroup'
export interface SlaPolicyLinks {
  readonly choices: Readonly<Record<SlaPolicyLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'helpdesk.sla-policy.read' } as const

export function slaPolicyLinkQueryHandlers(links: SlaPolicyLinks) {
  const choices: QueryHandlerRegistration<{ source: SlaPolicyLinkSource }, LinkOption[]> = {
    query: ListSlaPolicyLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(contactsPartnerGroup)$/ }) ?? ''
      r.done()
      return { source: source as SlaPolicyLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
