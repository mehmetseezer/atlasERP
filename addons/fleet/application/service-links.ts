/**
 * Servisler: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/service-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListServiceLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type ServiceLinkSource = 'baseUser'
export interface ServiceLinks {
  readonly choices: Readonly<Record<ServiceLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'fleet.service.read' } as const

export function serviceLinkQueryHandlers(links: ServiceLinks) {
  const choices: QueryHandlerRegistration<{ source: ServiceLinkSource }, LinkOption[]> = {
    query: ListServiceLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as ServiceLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
