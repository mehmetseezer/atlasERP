/**
 * İş emirleri: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/work-order-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListWorkOrderLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type WorkOrderLinkSource = 'productVariant' | 'stockWarehouse'
export interface WorkOrderLinks {
  readonly choices: Readonly<Record<WorkOrderLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'manufacturing.work-order.read' } as const

export function workOrderLinkQueryHandlers(links: WorkOrderLinks) {
  const choices: QueryHandlerRegistration<{ source: WorkOrderLinkSource }, LinkOption[]> = {
    query: ListWorkOrderLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(productVariant|stockWarehouse)$/ }) ?? ''
      r.done()
      return { source: source as WorkOrderLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
