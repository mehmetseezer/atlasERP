/**
 * Değişken girişler: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/adjustment-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListAdjustmentLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type AdjustmentLinkSource = 'hrEmployee'
export interface AdjustmentLinks {
  readonly choices: Readonly<Record<AdjustmentLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'payroll.adjustment.read' } as const

export function adjustmentLinkQueryHandlers(links: AdjustmentLinks) {
  const choices: QueryHandlerRegistration<{ source: AdjustmentLinkSource }, LinkOption[]> = {
    query: ListAdjustmentLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(hrEmployee)$/ }) ?? ''
      r.done()
      return { source: source as AdjustmentLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
