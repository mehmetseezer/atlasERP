/**
 * Km okumaları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/odometer-log-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListOdometerLogLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type OdometerLogLinkSource = 'baseUser'
export interface OdometerLogLinks {
  readonly choices: Readonly<Record<OdometerLogLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'fleet.odometer-log.read' } as const

export function odometerLogLinkQueryHandlers(links: OdometerLogLinks) {
  const choices: QueryHandlerRegistration<{ source: OdometerLogLinkSource }, LinkOption[]> = {
    query: ListOdometerLogLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as OdometerLogLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
