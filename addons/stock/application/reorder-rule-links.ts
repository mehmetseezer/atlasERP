/**
 * Yeniden sipariş kuralları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/reorder-rule-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListReorderRuleLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type ReorderRuleLinkSource = 'productVariant'
export interface ReorderRuleLinks {
  readonly choices: Readonly<Record<ReorderRuleLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'stock.reorder-rule.read' } as const

export function reorderRuleLinkQueryHandlers(links: ReorderRuleLinks) {
  const choices: QueryHandlerRegistration<{ source: ReorderRuleLinkSource }, LinkOption[]> = {
    query: ListReorderRuleLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(productVariant)$/ }) ?? ''
      r.done()
      return { source: source as ReorderRuleLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
