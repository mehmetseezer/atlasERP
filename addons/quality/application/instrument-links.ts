/**
 * Ölçüm aletleri: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/instrument-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListInstrumentLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type InstrumentLinkSource = 'baseUser'
export interface InstrumentLinks {
  readonly choices: Readonly<Record<InstrumentLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'quality.instrument.read' } as const

export function instrumentLinkQueryHandlers(links: InstrumentLinks) {
  const choices: QueryHandlerRegistration<{ source: InstrumentLinkSource }, LinkOption[]> = {
    query: ListInstrumentLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as InstrumentLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
