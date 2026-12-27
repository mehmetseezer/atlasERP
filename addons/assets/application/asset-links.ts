/**
 * Sabit kıymetler: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/asset-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetAssetLinked, ListAssetLinkChoices } from '../contracts/index.ts'
import type { AssetRow } from './asset.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type AssetLinkSource = 'baseUser' | 'financeVendorBill'
export interface AssetLinks {
  readonly choices: Readonly<Record<AssetLinkSource, () => Promise<LinkOption[]>>>
  linked(row: AssetRow): Promise<Array<{ label: string; value: string }>>
}

const READ = { permission: 'assets.asset.read' } as const

export function assetLinkQueryHandlers(table: ScopedTable<AssetRow>, links: AssetLinks) {
  const choices: QueryHandlerRegistration<{ source: AssetLinkSource }, LinkOption[]> = {
    query: ListAssetLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser|financeVendorBill)$/ }) ?? ''
      r.done()
      return { source: source as AssetLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  const linked: QueryHandlerRegistration<{ id: string }, Array<{ label: string; value: string }>> = {
    query: GetAssetLinked,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Sabit kıymet bulunamadı.'))
      return links.linked(row)
    },
  }
  return [choices, linked]
}
