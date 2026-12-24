/**
 * Bekleyen edinimler: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/pending-acquisition-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListPendingAcquisitionLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type PendingAcquisitionLinkSource = 'financeVendorBill'
export interface PendingAcquisitionLinks {
  readonly choices: Readonly<Record<PendingAcquisitionLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'assets.pending-acquisition.read' } as const

export function pendingAcquisitionLinkQueryHandlers(links: PendingAcquisitionLinks) {
  const choices: QueryHandlerRegistration<{ source: PendingAcquisitionLinkSource }, LinkOption[]> = {
    query: ListPendingAcquisitionLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(financeVendorBill)$/ }) ?? ''
      r.done()
      return { source: source as PendingAcquisitionLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
