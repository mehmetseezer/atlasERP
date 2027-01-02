/** Müşteri ilişkileri · Takip listesi ve görüşme kaydı (ADR-0084). */
import { AuthorizationError, NotFoundError, __, dateText } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ActivityKindOptions,
  ActivityResultOptions,
  GetActivity,
  GetFollowUps,
  GetLead,
  GetOpportunity,
  ListActivityLinkChoices,
  LogContact,
  type ActivityDto,
  type ActivityKind,
  type ActivityResult,
  type ContactLogInput,
  type FollowUpDto,
} from '../../../contracts/index.ts'
import { followUpRow, relationship, talkedOn, telHref, type Back } from '../follow-up-view.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const MAX_ROWS = 50

/** Kullanıcı listesini görme izni yoksa adlar boş kalır. */
async function users(ctx: HttpRequestContext) {
  try {
    return await ctx.queries.ask(ListActivityLinkChoices, { source: 'baseUser' })
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const scope = str(ctx.query.scope) === 'all' ? 'all' : 'mine'
  const [rows, log, add, names] = await Promise.all([ctx.queries.ask(GetFollowUps, { scope }), ctx.can('crm.activity.complete'), ctx.can('crm.activity.create'), scope === 'all' ? users(ctx) : []])
  const name = new Map(names.map((u) => [u.value, u.label]))
  const asked = str(ctx.query.ownerId)
  const ownerId = scope === 'all' && name.has(asked) ? asked : ''
  const shown = ownerId ? rows.filter((f) => f.ownerId === ownerId) : rows
  const section = (title: string, reasons: ReadonlyArray<FollowUpDto['reason']>) => {
    const found = shown.filter((f) => reasons.includes(f.reason))
    return found.length
      ? [{ title, count: found.length, more: Math.max(0, found.length - MAX_ROWS), rows: found.slice(0, MAX_ROWS).map((f) => followUpRow(ctx, f, { log, add }, 'follow-ups', f.ownerId ? scope === 'all' ? (name.get(f.ownerId) ?? '') : '' : __('Sahipsiz'))) }]
      : []
  }
  return respond.view('crm::follow-ups/index', {
    scope,
    ownerId,
    owners: names.filter((u) => rows.some((f) => f.ownerId === u.value)),
    saved: ctx.query.saved === '1' ? __('Görüşme kaydedildi.') : '',
    sections: [...section(__('Günü gelen işler'), ['overdue', 'today']), ...section(__('Aranacak yeni adaylar'), ['lateLead', 'newLead']), ...section(__('İlgi bekleyenler'), ['closePassed', 'quoteDue', 'silent']), ...section(__('Sonraki adımı olmayanlar'), ['noNextStep'])],
    links: { workspace: ctx.url('workspace.index'), index: ctx.url('follow-ups.index'), mine: ctx.url('follow-ups.index'), all: `${ctx.url('follow-ups.index')}?scope=all` },
  })
}

// --- Görüşme kaydı ------------------------------------------------------------------------------

interface Target {
  activityId: string
  leadId: string
  opportunityId: string
  back: Back
}
interface Values {
  kind: string
  result: string
  outcome: string
  durationMin: string
  nextKind: string
  nextSubject: string
  nextDueOn: string
  nextDueTime: string
}
const target = (from: Record<string, unknown>): Target => {
  const back = str(from.back)
  return { activityId: str(from.activityId), leadId: str(from.leadId), opportunityId: str(from.opportunityId), back: back === 'workspace' || back === 'record' ? back : 'follow-ups' }
}
/** Görüşülen kaydı görme izni yoksa aktivite yine işlenir; bilgisi gösterilmez. */
async function hidden<T>(load: () => Promise<T>): Promise<T | null> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError || error instanceof NotFoundError) return null
    throw error
  }
}

async function subject(ctx: HttpRequestContext, t: Target) {
  const activity: ActivityDto | null = t.activityId ? await ctx.queries.ask(GetActivity, { id: t.activityId }) : null
  const opportunityId = activity ? activity.opportunityId : t.opportunityId
  const leadId = activity ? activity.leadId : t.leadId
  const load = <T>(work: () => Promise<T>) => (activity ? hidden(work) : work())
  if (opportunityId) {
    const record = await load(() => ctx.queries.ask(GetOpportunity, { id: opportunityId }))
    return { activity, name: record?.name ?? '', number: record?.number ?? '', href: record ? ctx.url('opportunities.show', { id: opportunityId }) : '', relation: record && (await relationship(ctx, { opportunityId })) }
  }
  if (leadId) {
    const record = await load(() => ctx.queries.ask(GetLead, { id: leadId }))
    return { activity, name: record?.title ?? '', number: record?.number ?? '', href: record ? ctx.url('leads.show', { id: leadId }) : '', relation: record && (await relationship(ctx, { leadId })) }
  }
  if (!activity) throw new NotFoundError(__('Aktivite bulunamadı.'))
  return { activity, name: '', number: '', href: '', relation: null }
}

const backHref = (ctx: HttpRequestContext, t: Target, record: string) =>
  t.back === 'workspace' ? ctx.url('workspace.index') : t.back === 'record' && record ? record : ctx.url('follow-ups.index')

async function logPage(ctx: HttpRequestContext, t: Target, values: Partial<Values>, failure?: FormFailure): Promise<HttpResponse> {
  const s = await subject(ctx, t)
  const contact = s.relation?.contact
  const last = s.relation?.history[0]
  const row = (label: string, value: string | undefined) => (value ? [{ label, value }] : [])
  return respond.view(
    'crm::follow-ups/log',
    {
      title: s.activity?.subject || __('{name} ile görüşme', { name: contact?.company || s.name }),
      failure: failure ?? null,
      tel: telHref(contact?.phone ?? ''),
      about: [
        ...row(__('Şirket'), contact?.company),
        ...row(__('Kişi'), contact?.name),
        ...row(__('Telefon'), contact?.phone),
        ...row(__('E-posta'), contact?.email),
        ...row(__('Kayıt'), [s.number, s.name].filter(Boolean).join(' · ')),
        ...row(__('Son görüşme'), last && `${dateText(talkedOn(last))}: ${last.outcome}`),
      ],
      values: { kind: s.activity?.kind ?? 'call', outcome: s.activity?.outcome ?? '', result: 'reached', nextKind: 'call', ...values },
      // Görev görüşme değildir: ulaşıldı mı diye sorulmaz.
      isTask: s.activity?.kind === 'task',
      options: { kind: ActivityKindOptions.filter((o) => o.value !== 'task'), nextKind: ActivityKindOptions, result: ActivityResultOptions },
      canPlan: await ctx.can('crm.activity.create'),
      hidden: Object.entries(t).filter(([, v]) => v).map(([name, value]) => ({ name, value })),
      links: { action: ctx.url('contact-log.store'), back: backHref(ctx, t, s.href), followUps: ctx.url('follow-ups.index') },
    },
    failure ? 422 : 200
  )
}

export const newLog = (ctx: HttpRequestContext) => logPage(ctx, target(ctx.query), {})

export async function storeLog(ctx: HttpRequestContext): Promise<HttpResponse> {
  const b = ctx.body
  const t = target(b)
  const values: Values = { kind: str(b.kind), result: str(b.result), outcome: str(b.outcome), durationMin: str(b.durationMin), nextKind: str(b.nextKind), nextSubject: str(b.nextSubject), nextDueOn: str(b.nextDueOn), nextDueTime: str(b.nextDueTime) }
  // Tarihsiz konu ya da saat unutulmuş plandır; sessizce atılmaz.
  const plans = values.nextDueOn || values.nextSubject || values.nextDueTime
  const input: ContactLogInput = {
    ...(t.activityId ? { activityId: t.activityId } : {}),
    ...(t.leadId ? { leadId: t.leadId } : {}),
    ...(t.opportunityId ? { opportunityId: t.opportunityId } : {}),
    kind: values.kind as ActivityKind,
    result: values.result as ActivityResult,
    outcome: values.outcome,
    ...(values.durationMin ? { durationMin: Number(values.durationMin) } : {}),
    ...(plans ? { next: { kind: values.nextKind as ActivityKind, subject: values.nextSubject, dueOn: values.nextDueOn, dueTime: values.nextDueTime } } : {}),
  }
  try {
    const { activity } = await ctx.commands.dispatch(LogContact, input)
    const record = activity.opportunityId ? ctx.url('opportunities.show', { id: activity.opportunityId }) : activity.leadId ? ctx.url('leads.show', { id: activity.leadId }) : ''
    return respond.redirect(`${backHref(ctx, t, record)}?saved=1`)
  } catch (error) {
    return logPage(ctx, t, values, formFailure(error))
  }
}
