/**
 * E-posta adresleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateMailbox,
  DeleteMailbox,
  GetMailbox,
  ListMailboxes,
  UpdateMailbox,
  type MailboxDto,
  type MailboxInput,
} from '../contracts/index.ts'
import { EMAIL } from '../domain/mail.ts'

export type MailboxRow = {
  id: string
  company_id: string
  address: string
  display_name: string
  team_id: string | null
  imap_host: string
  imap_port: number
  imap_user: string
  signature: string
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'helpdesk.mailbox.read' } as const
const CREATE = { permission: 'helpdesk.mailbox.create' } as const
const UPDATE = { permission: 'helpdesk.mailbox.update' } as const
const DELETE = { permission: 'helpdesk.mailbox.delete' } as const
const RESOURCE = 'helpdesk.mailbox'


export function toMailbox(r: MailboxRow): MailboxDto {
  return {
    id: r.id,
    address: r.address,
    displayName: r.display_name,
    teamId: r.team_id,
    imapHost: r.imap_host,
    imapPort: r.imap_port,
    imapUser: r.imap_user,
    signature: r.signature,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readMailboxInput(r: InputReader): MailboxInput {
  const address = (r.text('address', { required: true, max: 200, pattern: EMAIL, patternMessage: __('geçerli bir e-posta adresi değil') }) ?? '').toLowerCase()
  const displayName = r.text('displayName', { max: 200 }) ?? ''
  const teamId = r.text('teamId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const imapHost = r.text('imapHost', { required: true, max: 200, pattern: /^[A-Za-z0-9.-]+$/, patternMessage: __('yalnızca sunucu adı (ör. imap.ornek.com)') }) ?? ''
  const imapPort = r.int('imapPort', { required: true, min: 1, max: 65535 })
  const imapUser = r.text('imapUser', { required: true, max: 200 }) ?? ''
  const signature = r.text('signature', { max: 2000 }) ?? ''
  const active = r.bool('active') ?? true
  return {
    address,
    displayName,
    ...(teamId !== undefined ? { teamId } : {}),
    imapHost,
    imapPort: imapPort as number,
    imapUser,
    signature,
    active,
  }
}

const columnsOf = (input: MailboxInput) => ({
    address: input.address,
    display_name: input.displayName ?? '',
    team_id: input.teamId ?? null,
    imap_host: input.imapHost,
    imap_port: input.imapPort,
    imap_user: input.imapUser,
    signature: input.signature ?? '',
    active: input.active ? 1 : 0,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/mailbox-refs.ts). */
export interface MailboxRefs {
  teamId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: MailboxRefs, input: MailboxInput, before?: MailboxRow) {
  const links = [
    { path: 'teamId', value: input.teamId, old: before?.team_id, find: refs.teamId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

export function mailboxQueryHandlers(table: ScopedTable<MailboxRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, MailboxDto[]> = {
    query: ListMailboxes,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['address', 'asc']] })).map(toMailbox)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, MailboxDto> = {
    query: GetMailbox,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('E-posta adresi bulunamadı.'))
      return toMailbox(row)
    },
  }
  return [list, get]
}

/** Aynı adres iki kez tanımlanırsa her ileti iki kez okunur. */
async function assertUnique(table: ScopedTable<MailboxRow>, address: string, id?: string) {
  const same = await table.findOne({ address })
  if (same && same.id !== id) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'address', message: __('bu adres zaten tanımlı') }])
}

export function mailboxCommandHandlers(table: ScopedTable<MailboxRow>, refs: MailboxRefs, forget: (ctx: HandlerContext, id: string) => Promise<void>) {
  const create: CommandHandlerRegistration<MailboxInput, MailboxDto> = {
    command: CreateMailbox,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readMailboxInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      await assertUnique(table, input.address)
      const now = ctx.now().toISOString()
      const row: MailboxRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toMailbox(row)
    },
  }

  const update: CommandHandlerRegistration<MailboxInput & { id: string; version: number }, MailboxDto> = {
    command: UpdateMailbox,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readMailboxInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('E-posta adresi bulunamadı.'))
      await assertRefs(refs, input, before)
      await assertUnique(table, input.address, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toMailbox({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteMailbox,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('E-posta adresi bulunamadı.'))
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      await forget(ctx, row.id)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
