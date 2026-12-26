/**
 * Satış hedefleri: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/target-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListTargetLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type TargetLinkSource = 'baseUser'
export interface TargetLinks {
  readonly choices: Readonly<Record<TargetLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'sales.target.read' } as const

export function targetLinkQueryHandlers(links: TargetLinks) {
  const choices: QueryHandlerRegistration<{ source: TargetLinkSource }, LinkOption[]> = {
    query: ListTargetLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as TargetLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
