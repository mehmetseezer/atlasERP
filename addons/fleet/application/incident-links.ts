/**
 * Hasar ve cezalar: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/incident-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListIncidentLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type IncidentLinkSource = 'baseUser'
export interface IncidentLinks {
  readonly choices: Readonly<Record<IncidentLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'fleet.incident.read' } as const

export function incidentLinkQueryHandlers(links: IncidentLinks) {
  const choices: QueryHandlerRegistration<{ source: IncidentLinkSource }, LinkOption[]> = {
    query: ListIncidentLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as IncidentLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
