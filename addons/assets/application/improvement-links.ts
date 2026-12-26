/**
 * Değer artışları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/improvement-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListImprovementLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type ImprovementLinkSource = 'financeVendorBill'
export interface ImprovementLinks {
  readonly choices: Readonly<Record<ImprovementLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'assets.improvement.read' } as const

export function improvementLinkQueryHandlers(links: ImprovementLinks) {
  const choices: QueryHandlerRegistration<{ source: ImprovementLinkSource }, LinkOption[]> = {
    query: ListImprovementLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(financeVendorBill)$/ }) ?? ''
      r.done()
      return { source: source as ImprovementLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
