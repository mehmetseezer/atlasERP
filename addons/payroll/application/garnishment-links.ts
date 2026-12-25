/**
 * İcralar: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/garnishment-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListGarnishmentLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type GarnishmentLinkSource = 'hrEmployee'
export interface GarnishmentLinks {
  readonly choices: Readonly<Record<GarnishmentLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'payroll.garnishment.read' } as const

export function garnishmentLinkQueryHandlers(links: GarnishmentLinks) {
  const choices: QueryHandlerRegistration<{ source: GarnishmentLinkSource }, LinkOption[]> = {
    query: ListGarnishmentLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(hrEmployee)$/ }) ?? ''
      r.done()
      return { source: source as GarnishmentLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
