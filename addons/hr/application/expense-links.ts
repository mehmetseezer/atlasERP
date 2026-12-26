/**
 * Masraf talepleri: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/expense-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListExpenseLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type ExpenseLinkSource = 'baseUser'
export interface ExpenseLinks {
  readonly choices: Readonly<Record<ExpenseLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'hr.expense.read' } as const

export function expenseLinkQueryHandlers(links: ExpenseLinks) {
  const choices: QueryHandlerRegistration<{ source: ExpenseLinkSource }, LinkOption[]> = {
    query: ListExpenseLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as ExpenseLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
