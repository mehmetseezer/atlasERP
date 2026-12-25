/**
 * Planlama kuralları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/planning-rule-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListMrpLinkChoices, ListPlanningRuleLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type PlanningRuleLinkSource = 'productVariant' | 'stockWarehouse'
export interface PlanningRuleLinks {
  readonly choices: Readonly<Record<PlanningRuleLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'manufacturing.planning-rule.read' } as const

export function planningRuleLinkQueryHandlers(links: PlanningRuleLinks) {
  const choices: QueryHandlerRegistration<{ source: PlanningRuleLinkSource }, LinkOption[]> = {
    query: ListPlanningRuleLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(productVariant|stockWarehouse)$/ }) ?? ''
      r.done()
      return { source: source as PlanningRuleLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  // İhtiyaç planlaması aynı adları kendi okuma izniyle gösterir.
  return [choices, { ...choices, query: ListMrpLinkChoices, access: { permission: 'manufacturing.mrp.read' } }]
}
