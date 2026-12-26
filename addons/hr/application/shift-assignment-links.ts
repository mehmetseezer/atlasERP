/**
 * Vardiya atamaları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/shift-assignment-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListShiftAssignmentLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type ShiftAssignmentLinkSource = 'baseUser'
export interface ShiftAssignmentLinks {
  readonly choices: Readonly<Record<ShiftAssignmentLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'hr.shift-assignment.read' } as const

export function shiftAssignmentLinkQueryHandlers(links: ShiftAssignmentLinks) {
  const choices: QueryHandlerRegistration<{ source: ShiftAssignmentLinkSource }, LinkOption[]> = {
    query: ListShiftAssignmentLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as ShiftAssignmentLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
