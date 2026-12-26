/**
 * Zimmetler: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/asset-issue-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListAssetIssueLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type AssetIssueLinkSource = 'baseUser'
export interface AssetIssueLinks {
  readonly choices: Readonly<Record<AssetIssueLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'hr.asset-issue.read' } as const

export function assetIssueLinkQueryHandlers(links: AssetIssueLinks) {
  const choices: QueryHandlerRegistration<{ source: AssetIssueLinkSource }, LinkOption[]> = {
    query: ListAssetIssueLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as AssetIssueLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
