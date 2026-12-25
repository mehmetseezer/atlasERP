/**
 * DÖF aksiyonları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/capa-action-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListCapaActionLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type CapaActionLinkSource = 'baseUser'
export interface CapaActionLinks {
  readonly choices: Readonly<Record<CapaActionLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'quality.capa-action.read' } as const

export function capaActionLinkQueryHandlers(links: CapaActionLinks) {
  const choices: QueryHandlerRegistration<{ source: CapaActionLinkSource }, LinkOption[]> = {
    query: ListCapaActionLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as CapaActionLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
