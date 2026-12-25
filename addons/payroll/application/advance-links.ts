/**
 * Avanslar: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/advance-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListAdvanceLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type AdvanceLinkSource = 'hrEmployee'
export interface AdvanceLinks {
  readonly choices: Readonly<Record<AdvanceLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'payroll.advance.read' } as const

export function advanceLinkQueryHandlers(links: AdvanceLinks) {
  const choices: QueryHandlerRegistration<{ source: AdvanceLinkSource }, LinkOption[]> = {
    query: ListAdvanceLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(hrEmployee)$/ }) ?? ''
      r.done()
      return { source: source as AdvanceLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
