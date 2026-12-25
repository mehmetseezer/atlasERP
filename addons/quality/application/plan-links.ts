/**
 * Kontrol planları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/plan-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListPlanLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type PlanLinkSource = 'productProduct' | 'productCategory' | 'contactsPartner' | 'baseUser'
export interface PlanLinks {
  readonly choices: Readonly<Record<PlanLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'quality.plan.read' } as const

export function planLinkQueryHandlers(links: PlanLinks) {
  const choices: QueryHandlerRegistration<{ source: PlanLinkSource }, LinkOption[]> = {
    query: ListPlanLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(productProduct|productCategory|contactsPartner|baseUser)$/ }) ?? ''
      r.done()
      return { source: source as PlanLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
