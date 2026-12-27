/**
 * Fırsatlar: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/opportunity-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetOpportunityLinked, ListOpportunityLinkChoices } from '../contracts/index.ts'
import { visibleOpportunity, type OpportunityRow } from './opportunity.ts'
import type { TeamDirectory } from './team-directory.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type OpportunityLinkSource = 'contactsPartner' | 'baseUser' | 'salesQuotation' | 'productVariant'
export interface OpportunityLinks {
  readonly choices: Readonly<Record<OpportunityLinkSource, () => Promise<LinkOption[]>>>
  linked(row: OpportunityRow): Promise<Array<{ label: string; value: string }>>
}

const READ = { permission: 'crm.opportunity.read' } as const

export function opportunityLinkQueryHandlers(teams: TeamDirectory, table: ScopedTable<OpportunityRow>, links: OpportunityLinks) {
  const choices: QueryHandlerRegistration<{ source: OpportunityLinkSource }, LinkOption[]> = {
    query: ListOpportunityLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(contactsPartner|baseUser|salesQuotation|productVariant)$/ }) ?? ''
      r.done()
      return { source: source as OpportunityLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  const linked: QueryHandlerRegistration<{ id: string }, Array<{ label: string; value: string }>> = {
    query: GetOpportunityLinked,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleOpportunity(ctx, teams))(row)) throw new NotFoundError(__('Fırsat bulunamadı.'))
      return links.linked(row)
    },
  }
  return [choices, linked]
}
