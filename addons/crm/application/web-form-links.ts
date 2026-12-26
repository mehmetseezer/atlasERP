/**
 * Web formları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/web-form-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListWebFormLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type WebFormLinkSource = 'baseUser'
export interface WebFormLinks {
  readonly choices: Readonly<Record<WebFormLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'crm.web-form.read' } as const

export function webFormLinkQueryHandlers(links: WebFormLinks) {
  const choices: QueryHandlerRegistration<{ source: WebFormLinkSource }, LinkOption[]> = {
    query: ListWebFormLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as WebFormLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
