/**
 * Ürün reçeteleri: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/bom-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListBomLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type BomLinkSource = 'productVariant'
export interface BomLinks {
  readonly choices: Readonly<Record<BomLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'manufacturing.bom.read' } as const

export function bomLinkQueryHandlers(links: BomLinks) {
  const choices: QueryHandlerRegistration<{ source: BomLinkSource }, LinkOption[]> = {
    query: ListBomLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(productVariant)$/ }) ?? ''
      r.done()
      return { source: source as BomLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
