/**
 * İzin talepleri: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/leave-request-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListLeaveRequestLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type LeaveRequestLinkSource = 'baseUser'
export interface LeaveRequestLinks {
  readonly choices: Readonly<Record<LeaveRequestLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'hr.leave-request.read' } as const

export function leaveRequestLinkQueryHandlers(links: LeaveRequestLinks) {
  const choices: QueryHandlerRegistration<{ source: LeaveRequestLinkSource }, LinkOption[]> = {
    query: ListLeaveRequestLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as LeaveRequestLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
