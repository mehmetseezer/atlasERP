/**
 * Muayeneler: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/inspection-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListInspectionLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type InspectionLinkSource = 'productVariant' | 'contactsPartner' | 'baseUser'
export interface InspectionLinks {
  readonly choices: Readonly<Record<InspectionLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'quality.inspection.read' } as const

export function inspectionLinkQueryHandlers(links: InspectionLinks) {
  const choices: QueryHandlerRegistration<{ source: InspectionLinkSource }, LinkOption[]> = {
    query: ListInspectionLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(productVariant|contactsPartner|baseUser)$/ }) ?? ''
      r.done()
      return { source: source as InspectionLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
