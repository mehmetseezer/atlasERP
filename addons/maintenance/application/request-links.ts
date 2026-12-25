/**
 * Arıza bildirimleri: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/request-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListRequestLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type RequestLinkSource = 'baseUser'
export interface RequestLinks {
  readonly choices: Readonly<Record<RequestLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'maintenance.request.read' } as const

export function requestLinkQueryHandlers(links: RequestLinks) {
  const choices: QueryHandlerRegistration<{ source: RequestLinkSource }, LinkOption[]> = {
    query: ListRequestLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as RequestLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
