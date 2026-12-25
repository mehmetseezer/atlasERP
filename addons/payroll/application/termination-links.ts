/**
 * Kıdem ve ihbar hesabı: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/termination-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListTerminationLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type TerminationLinkSource = 'hrEmployee'
export interface TerminationLinks {
  readonly choices: Readonly<Record<TerminationLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'payroll.termination.read' } as const

export function terminationLinkQueryHandlers(links: TerminationLinks) {
  const choices: QueryHandlerRegistration<{ source: TerminationLinkSource }, LinkOption[]> = {
    query: ListTerminationLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(hrEmployee)$/ }) ?? ''
      r.done()
      return { source: source as TerminationLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
