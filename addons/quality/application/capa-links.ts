/**
 * DÖF kayıtları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/capa-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListCapaLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type CapaLinkSource = 'baseUser'
export interface CapaLinks {
  readonly choices: Readonly<Record<CapaLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'quality.capa.read' } as const

export function capaLinkQueryHandlers(links: CapaLinks) {
  const choices: QueryHandlerRegistration<{ source: CapaLinkSource }, LinkOption[]> = {
    query: ListCapaLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as CapaLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
