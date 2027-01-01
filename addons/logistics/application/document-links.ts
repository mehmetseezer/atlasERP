/**
 * Belgeler: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/document-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListDocumentLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type DocumentLinkSource = 'fleetVehicle' | 'fleetDriver' | 'baseUser'
export interface DocumentLinks {
  readonly choices: Readonly<Record<DocumentLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'logistics.document.read' } as const

export function documentLinkQueryHandlers(links: DocumentLinks) {
  const choices: QueryHandlerRegistration<{ source: DocumentLinkSource }, LinkOption[]> = {
    query: ListDocumentLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(fleetVehicle|fleetDriver|baseUser)$/ }) ?? ''
      r.done()
      return { source: source as DocumentLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
