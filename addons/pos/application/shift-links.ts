/**
 * Vardiyalar: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/shift-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListShiftLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type ShiftLinkSource = 'baseUser' | 'financeInvoice'
export interface ShiftLinks {
  readonly choices: Readonly<Record<ShiftLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'pos.shift.read' } as const

export function shiftLinkQueryHandlers(links: ShiftLinks) {
  const choices: QueryHandlerRegistration<{ source: ShiftLinkSource }, LinkOption[]> = {
    query: ListShiftLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser|financeInvoice)$/ }) ?? ''
      r.done()
      return { source: source as ShiftLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
