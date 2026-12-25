/**
 * Sürücü atamaları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/assignment-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListAssignmentLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type AssignmentLinkSource = 'baseUser'
export interface AssignmentLinks {
  readonly choices: Readonly<Record<AssignmentLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'fleet.assignment.read' } as const

export function assignmentLinkQueryHandlers(links: AssignmentLinks) {
  const choices: QueryHandlerRegistration<{ source: AssignmentLinkSource }, LinkOption[]> = {
    query: ListAssignmentLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as AssignmentLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
