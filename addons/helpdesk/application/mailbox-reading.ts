/** Posta kutusunun parolası, son okuma durumu ve kalınan yer. */
import { NotFoundError, __ } from '@atlas/kernel'
import { defineCommand, defineJob, defineQuery, ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type MailboxCursor, type QueryHandlerRegistration } from '@atlas/sdk'
import { CheckMailboxes, ListMailboxStatuses, SetMailboxPassword, type MailboxStatusDto } from '../contracts/index.ts'
import type { MailboxRow } from './mailbox.ts'
import type { HelpdeskTables } from './tables.ts'

const READ = { permission: 'helpdesk.mailbox.read' } as const
const UPDATE = { permission: 'helpdesk.mailbox.update' } as const

export const FetchMailJob = defineJob<void>('helpdesk.fetch-mail')
export const passwordKey = (mailboxId: string) => `helpdesk.mailbox-${mailboxId.toLowerCase()}`
const accountOf = (m: MailboxRow) => `${m.imap_user}@${m.imap_host}:${m.imap_port}`

export interface MailboxSource {
  readonly id: string
  readonly host: string
  readonly port: number
  readonly user: string
  readonly account: string
  readonly cursor?: MailboxCursor
}
/** İzin: helpdesk.mailbox.update. Okunacak etkin kutular ve kalınan yer. */
export const ListMailboxSources = defineQuery<Record<string, never>, MailboxSource[]>('helpdesk.list-mailbox-sources.v1')
/** İzin: helpdesk.mailbox.update. Okumanın sonucu; `cursor` yoksa kalınan yer değişmez. */
export const RecordMailboxCheck = defineCommand<{ readonly id: string; readonly account: string; readonly cursor?: MailboxCursor; readonly error?: string }, void>('helpdesk.record-mailbox-check.v1')

/** Silinen adresin parolası ve kalınan yeri kalmaz. */
export const forgetMailbox = (t: Pick<HelpdeskTables, 'mailboxStates'>) => async (ctx: HandlerContext, id: string): Promise<void> => {
  await t.mailboxStates.delete({ mailbox_id: id })
  if (await ctx.secrets.get(passwordKey(id))) await ctx.secrets.set(passwordKey(id), '-')
}

type Ctx = Pick<HandlerContext, 'secrets'>

export function mailboxReadingQueryHandlers(t: HelpdeskTables) {
  const statuses: QueryHandlerRegistration<Record<string, never>, MailboxStatusDto[]> = {
    query: ListMailboxStatuses,
    access: READ,
    async handle(_input, ctx: Ctx) {
      const states = new Map((await t.mailboxStates.find({})).map((x) => [x.mailbox_id, x]))
      return Promise.all(
        (await t.mailboxes.find({})).map(async (m) => ({
          mailboxId: m.id,
          hasPassword: !!(await ctx.secrets.get(passwordKey(m.id))),
          checkedAt: states.get(m.id)?.checked_at ?? null,
          lastError: states.get(m.id)?.last_error ?? '',
        }))
      )
    },
  }
  const sources: QueryHandlerRegistration<Record<string, never>, MailboxSource[]> = {
    query: ListMailboxSources,
    access: UPDATE,
    async handle() {
      const states = new Map((await t.mailboxStates.find({})).map((x) => [x.mailbox_id, x]))
      return (await t.mailboxes.find({ active: 1 })).map((m) => {
        const [state, account] = [states.get(m.id), accountOf(m)]
        // Sunucu ya da kullanıcı değiştiyse kalınan yer başka kutuya aittir.
        const cursor = state?.validity && state.account === account ? { cursor: { validity: state.validity, uid: state.last_uid } } : {}
        return { id: m.id, host: m.imap_host, port: m.imap_port, user: m.imap_user, account, ...cursor }
      })
    },
  }
  return [statuses, sources]
}

export function mailboxReadingCommandHandlers(t: HelpdeskTables) {
  const password: CommandHandlerRegistration<{ id: string; password: string }, void> = {
    command: SetMailboxPassword,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const value = r.text('password', { required: true, max: 500 }) ?? ''
      r.done()
      return { id, password: value }
    },
    async handle(input, ctx) {
      if (!(await t.mailboxes.findOne({ id: input.id }))) throw new NotFoundError(__('E-posta adresi bulunamadı.'))
      await ctx.secrets.set(passwordKey(input.id), input.password)
      ctx.audit.resource('helpdesk.mailbox', input.id)
    },
  }
  const check: CommandHandlerRegistration<Record<string, never>, void> = {
    command: CheckMailboxes,
    access: UPDATE,
    handle: (_input, ctx) => ctx.jobs.enqueue(FetchMailJob, undefined, { uniqueKey: 'fetch-mail' }),
  }
  const record: CommandHandlerRegistration<{ id: string; account: string; cursor?: MailboxCursor; error?: string }, void> = {
    command: RecordMailboxCheck,
    access: UPDATE,
    async handle(input, ctx) {
      if (!(await t.mailboxes.findOne({ id: input.id }))) return
      const patch = {
        account: input.account,
        checked_at: ctx.now().toISOString(),
        last_error: (input.error ?? '').slice(0, 500),
        ...(input.cursor ? { validity: input.cursor.validity, last_uid: input.cursor.uid } : {}),
      }
      const state = await t.mailboxStates.findOne({ mailbox_id: input.id })
      if (!state) await t.mailboxStates.insert({ id: ctx.newId(), company_id: ctx.companyId!, mailbox_id: input.id, validity: '', last_uid: 0, ...patch })
      // Hesap değişip okuma başarısız olduysa eski kalınan yer yeni hesaba taşınmaz.
      else await t.mailboxStates.update({ id: state.id }, state.account !== input.account && !input.cursor ? { ...patch, validity: '', last_uid: 0 } : patch)
    },
  }
  return [password, check, record]
}
