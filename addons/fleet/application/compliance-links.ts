/**
 * Yasal takip: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/compliance-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListComplianceLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type ComplianceLinkSource = 'baseUser'
export interface ComplianceLinks {
  readonly choices: Readonly<Record<ComplianceLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'fleet.compliance.read' } as const

export function complianceLinkQueryHandlers(links: ComplianceLinks) {
  const choices: QueryHandlerRegistration<{ source: ComplianceLinkSource }, LinkOption[]> = {
    query: ListComplianceLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as ComplianceLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
