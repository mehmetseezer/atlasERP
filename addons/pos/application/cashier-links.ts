/**
 * Kasiyer yetkileri: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/cashier-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListCashierLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type CashierLinkSource = 'baseUser'
export interface CashierLinks {
  readonly choices: Readonly<Record<CashierLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'pos.cashier.read' } as const

export function cashierLinkQueryHandlers(links: CashierLinks) {
  const choices: QueryHandlerRegistration<{ source: CashierLinkSource }, LinkOption[]> = {
    query: ListCashierLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as CashierLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
