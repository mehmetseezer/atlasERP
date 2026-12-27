/** Destek · E-posta adresleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateMailbox,
  DeleteMailbox,
  GetMailbox,
  ListMailboxes,
  UpdateMailbox,
  ListTeams,
  CheckMailboxes,
  ListMailboxStatuses,
  SetMailboxPassword,
  type MailboxStatusDto,
  type MailboxDto,
  type MailboxInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { when } from '../ticket-view.ts'

const PREFIX = 'mailboxes'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('helpdesk.mailbox.create'), ctx.can('helpdesk.mailbox.update'), ctx.can('helpdesk.mailbox.delete')])
interface Option {
  readonly value: string
  readonly label: string
}
const optionLabel = (options: readonly Option[], value: string | null) =>
  options.find((o) => o.value === value)?.label ?? ''
/** Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

/** Kayıtlı bağlantı listede yoksa (pasif ya da izinsiz) kaybolmasın diye seçenek olarak eklenir. */
const withCurrent = (options: Option[], value: string | undefined): Option[] =>
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: __('Listede olmayan kayıt') }]

const teamOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListTeams, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )

/** Posta kutusunun son okuma durumu */
function statusOf(d: Pick<MailboxDto, 'active'>, s: MailboxStatusDto | undefined) {
  if (!d.active) return { text: __('Kapalı'), variant: 'neutral', detail: '' }
  if (!s?.hasPassword) return { text: __('Parola bekleniyor'), variant: 'warning', detail: __('IMAP parolasını girip kaydedin.') }
  if (s.lastError) return { text: __('Okunamıyor'), variant: 'danger', detail: s.lastError }
  return s.checkedAt ? { text: __('Okunuyor'), variant: 'success', detail: __('Son okuma {checkedAt}', { checkedAt: when(s.checkedAt) }) } : { text: __('Henüz okunmadı'), variant: 'neutral', detail: __('Kutular iki dakikada bir okunur.') }
}

/** Parola ayrı komutla, şifreli saklanır; boş bırakılırsa eskisi kalır. */
async function savePassword(ctx: HttpRequestContext, id: string): Promise<void> {
  const password = str(ctx.body.password)
  if (!password) return
  await ctx.commands.dispatch(SetMailboxPassword, { id, password })
  await ctx.commands.dispatch(CheckMailboxes, {})
}

export async function check(ctx: HttpRequestContext): Promise<HttpResponse> {
  await ctx.commands.dispatch(CheckMailboxes, {})
  return respond.redirect(ctx.url(`${PREFIX}.index`))
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate, canUpdate], teamChoices, statuses] = await Promise.all([
    ctx.queries.ask(ListMailboxes, {}),
    can(ctx),
    teamOptions(ctx),
    ctx.queries.ask(ListMailboxStatuses, {}),
  ])
  const status = new Map(statuses.map((s) => [s.mailboxId, s]))
  return respond.view('helpdesk::mailboxes/index', {
    canCreate,
    canUpdate,
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [d.address, d.displayName, optionLabel(teamChoices, d.teamId), d.imapHost],
        status: statusOf(d, status.get(d.id)),
      })),
      [
        { value: 'address', label: __('Destek adresi'), text: (r) => r.cells[0]! },
        { value: 'displayName', label: __('Gönderen adı'), text: (r) => r.cells[1]! },
        { value: 'teamId', label: __('Bilet açılacak ekip'), text: (r) => r.cells[2]! },
        { value: 'imapHost', label: __('IMAP sunucusu'), text: (r) => r.cells[3]! },
      ]
    ),
    links: { create: ctx.url(`${PREFIX}.new`), check: ctx.url(`${PREFIX}.check`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  address: string
  displayName: string
  teamId: string
  imapHost: string
  imapPort: string
  imapUser: string
  signature: string
  active: string
}

async function form(
  ctx: HttpRequestContext,
  record: MailboxDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [teamChoices] = await Promise.all([teamOptions(ctx)])
  return respond.view(
    'helpdesk::mailboxes/form',
    {
      record: record ?? null,
      status: record ? statusOf(record, (await ctx.queries.ask(ListMailboxStatuses, {})).find((s) => s.mailboxId === record.id)) : null,
      title: record ? record.displayName || record.address : __('Yeni e-posta adresi'),
      number: record ? record.address : '',
      values,
      options: {
        teamId: withCurrent(teamChoices, values.teamId),
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (d: MailboxDto): Values => ({
  address: d.address,
  displayName: d.displayName,
  teamId: d.teamId ?? '',
  imapHost: d.imapHost,
  imapPort: d.imapPort === null ? '' : String(d.imapPort),
  imapUser: d.imapUser,
  signature: d.signature,
  active: d.active ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  address: str(ctx.body.address),
  displayName: str(ctx.body.displayName),
  teamId: str(ctx.body.teamId),
  imapHost: str(ctx.body.imapHost),
  imapPort: str(ctx.body.imapPort),
  imapUser: str(ctx.body.imapUser),
  signature: str(ctx.body.signature),
  active: flag(ctx.body.active) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    address: v.address,
    displayName: v.displayName,
    ...(v.teamId ? { teamId: v.teamId } : {}),
    imapHost: v.imapHost,
    ...(v.imapPort ? { imapPort: Number(v.imapPort) } : {}),
    imapUser: v.imapUser,
    signature: v.signature,
    active: v.active === 'true',
  }) as MailboxInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  imapPort: '993',
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateMailbox, inputOf(v))
    await savePassword(ctx, record.id)
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetMailbox, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetMailbox, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateMailbox, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    await savePassword(ctx, record.id)
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetMailbox, { id: ctx.params.id! })
  return respond.view('helpdesk::mailboxes/delete', {
    record,
    title: record.displayName || record.address,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteMailbox, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetMailbox, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
