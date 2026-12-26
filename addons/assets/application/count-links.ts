/**
 * Kıymet sayımları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/count-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListCountLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type CountLinkSource = 'baseUser'
export interface CountLinks {
  readonly choices: Readonly<Record<CountLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'assets.count.read' } as const

export function countLinkQueryHandlers(links: CountLinks) {
  const choices: QueryHandlerRegistration<{ source: CountLinkSource }, LinkOption[]> = {
    query: ListCountLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as CountLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
