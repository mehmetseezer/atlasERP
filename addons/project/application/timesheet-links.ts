/**
 * Zaman kayıtları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/timesheet-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListTimesheetLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type TimesheetLinkSource = 'baseUser'
export interface TimesheetLinks {
  readonly choices: Readonly<Record<TimesheetLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'project.timesheet.read' } as const

export function timesheetLinkQueryHandlers(links: TimesheetLinks) {
  const choices: QueryHandlerRegistration<{ source: TimesheetLinkSource }, LinkOption[]> = {
    query: ListTimesheetLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as TimesheetLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
