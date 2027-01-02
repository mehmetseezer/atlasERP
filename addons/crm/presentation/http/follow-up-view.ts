/** Takip listesinin ekran metinleri ve bağlantıları (ADR-0084); çalışma alanı, takip listesi ve kayıt sayfaları kullanır. */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { localDate, type HttpRequestContext } from '@atlas/sdk'
import { ActivityKindOptions, ActivityResultOptions, GetRelationship, type ActivityDto, type FollowUpDto, type RelationshipDto } from '../../contracts/index.ts'

export type Tone = 'danger' | 'warning' | 'info'
const TONES: Record<FollowUpDto['reason'], Tone> = { overdue: 'danger', today: 'warning', lateLead: 'danger', newLead: 'info', closePassed: 'warning', quoteDue: 'warning', silent: 'warning', noNextStep: 'info' }
const ICONS = { call: 'ti ti-phone', meeting: 'ti ti-users', email: 'ti ti-mail', task: 'ti ti-checkbox' } as const

export function reasonText({ reason, days }: { readonly reason: FollowUpDto['reason']; readonly days: number }): string {
  switch (reason) {
    case 'overdue':
      return __('{days} gün gecikti', { days })
    case 'today':
      return __('Bugün')
    case 'lateLead':
      return __('{days} gündür aranmadı', { days })
    case 'newLead':
      return __('Yeni aday, aranmadı')
    case 'closePassed':
      return __('Kapanış tarihi {days} gün geçti', { days })
    case 'quoteDue':
      return days ? __('Teklif takibi {days} gün gecikti', { days }) : __('Teklifin takip günü')
    case 'silent':
      return __('{days} gündür görüşülmedi', { days })
    case 'noNextStep':
      return __('Sonraki adım planlanmamış')
  }
}
export const kindLabel = (kind: string) => ActivityKindOptions.find((o) => o.value === kind)?.label ?? ''
export const telHref = (phone: string) => (phone.replace(/\D/g, '').length >= 7 ? `tel:${phone.replace(/[^\d+]/g, '')}` : '')
export const moneyText = (v: string) => `${Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 0 })} TL`

/** Yapılmış görüşmenin günü: ileri tarihli plan erken yapıldıysa yapıldığı gün */
export const talkedOn = (a: ActivityDto): string => [a.dueOn, localDate(new Date(a.updatedAt))].sort()[0]!

/** Görüşme kaydı ekranının dönüş yerleri; adres kullanıcıdan alınmaz. */
export type Back = 'workspace' | 'follow-ups' | 'record'
export const contactLogHref = (ctx: HttpRequestContext, target: { activityId?: string; leadId?: string; opportunityId?: string }, back: Back) =>
  `${ctx.url('contact-log.new')}?${new URLSearchParams({ ...Object.fromEntries(Object.entries(target).filter(([, v]) => v)), back })}`

const recordHref = (ctx: HttpRequestContext, f: FollowUpDto) => ctx.url(f.type === 'lead' ? 'leads.show' : f.type === 'opportunity' ? 'opportunities.show' : 'activities.show', { id: f.id })

/** Liste satırı. `owner`: bütün ekibin listesinde sahibin adı. */
export function followUpRow(ctx: HttpRequestContext, f: FollowUpDto, can: { readonly log: boolean; readonly add: boolean }, back: Back, owner = '') {
  const note = f.lastNote && `${f.lastOn ? `${dateText(f.lastOn)}: ` : ''}${f.lastNote}`
  const target = f.activity ? { activityId: f.activity.id } : f.type === 'lead' ? { leadId: f.id } : { opportunityId: f.id }
  return {
    title: f.company || f.title,
    subtitle: [f.number, f.company ? f.title : ''].filter(Boolean).join(' · '),
    href: recordHref(ctx, f),
    icon: f.activity ? ICONS[f.activity.kind] : f.type === 'lead' ? 'ti ti-user-plus' : 'ti ti-target-arrow',
    tone: TONES[f.reason],
    reason: [reasonText(f), f.reason === 'today' ? f.activity?.dueTime : ''].filter(Boolean).join(' '),
    task: f.activity && f.activity.subject !== f.title ? `${kindLabel(f.activity.kind)}: ${f.activity.subject}` : '',
    contact: f.contact,
    phone: f.phone,
    tel: telHref(f.phone),
    email: f.email,
    note,
    hot: f.hot,
    revenue: f.revenue ? moneyText(f.revenue) : '',
    owner,
    quote: f.quotationId ? `/sales/quotations/${f.quotationId}` : '',
    log: can.log && (f.activity || can.add) ? contactLogHref(ctx, target, back) : '',
  }
}

/** Aday ve fırsat sayfasındaki görüşmeler; aktiviteleri görme izni yoksa null */
export async function relationship(ctx: HttpRequestContext, target: { readonly leadId: string } | { readonly opportunityId: string }): Promise<RelationshipDto | null> {
  try {
    return await ctx.queries.ask(GetRelationship, target)
  } catch (error) {
    if (error instanceof AuthorizationError) return null
    throw error
  }
}
export async function relationshipView(ctx: HttpRequestContext, target: { readonly leadId: string } | { readonly opportunityId: string }) {
  const r = await relationship(ctx, target)
  if (!r) return null
  const [log, add] = await Promise.all([ctx.can('crm.activity.complete'), ctx.can('crm.activity.create')])
  const line = (a: ActivityDto) => ({ href: ctx.url('activities.show', { id: a.id }), icon: ICONS[a.kind], subject: a.subject, date: [dateText(a.dueOn), a.dueTime].filter(Boolean).join(' ') })
  return {
    tel: telHref(r.contact.phone),
    phone: r.contact.phone,
    attention: r.attention && { text: reasonText(r.attention), tone: TONES[r.attention.reason] },
    planned: r.planned.map((a) => ({ ...line(a), log: log ? contactLogHref(ctx, { activityId: a.id }, 'record') : '' })),
    history: r.history.map((a) => ({
      ...line(a),
      date: dateText(talkedOn(a)),
      outcome: a.outcome,
      missed: a.result === 'no_answer' ? (ActivityResultOptions.find((o) => o.value === 'no_answer')?.label ?? '') : '',
    })),
    lead: r.lead && { ...r.lead, href: ctx.url('leads.show', { id: r.lead.id }) },
    log: log && add ? contactLogHref(ctx, target, 'record') : '',
    plan: add ? `${ctx.url('activities.new')}?${new URLSearchParams(target)}` : '',
  }
}
