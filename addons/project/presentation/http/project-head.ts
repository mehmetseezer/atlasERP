/** Projenin bütün sayfalarında aynı kalan üst bölüm: kimlik, süreç düğmeleri, ölçüler ve sekmeler. */
import { AuthorizationError, __ } from '@atlas/kernel'
import { processSteps, stateTone, type HttpRequestContext } from '@atlas/sdk'
import { ListProjectHealth, ListProjectLinkChoices, ProjectBillingTypeOptions, ProjectMachine, type ProjectDto, type ProjectHealthDto } from '../../contracts/index.ts'
import { signalRights, type SignalRights } from './signals.ts'
import { dmy, hourText, moneyText } from './time-view.ts'

export type HubTab = 'overview' | 'tasks' | 'plan' | 'team' | 'time' | 'billing' | 'details' | 'closing'

export const statusLabel = (id: string) => ProjectMachine.states.find((st) => st.id === id)?.label ?? id
export const isOpen = (project: ProjectDto) => (ProjectMachine.editable as readonly string[]).includes(project.status)

/** Bağlı kaydı görme izni olmayan kullanıcıda ad boş kalır. */
export async function linkName(ctx: HttpRequestContext, source: 'contactsPartner' | 'baseUser', id: string | null): Promise<string> {
  if (!id) return ''
  try {
    return (await ctx.queries.ask(ListProjectLinkChoices, { source })).find((o) => o.value === id)?.label ?? ''
  } catch (error) {
    if (error instanceof AuthorizationError) return ''
    throw error
  }
}

const meter = (percent: number, alert: number) => ({ value: percent, variant: percent >= 100 ? 'danger' : alert && percent >= alert ? 'warning' : 'primary' })

/** İlerleme, harcanan süre ve maliyet, faturalanan ve bekleyen tutar */
function figures(project: ProjectDto, health: ProjectHealthDto) {
  const { budget: b, tasks, contract } = health
  const money = (v: string) => moneyText(v, b.currencyCode)
  const billed = project.billingType !== 'internal' && !project.salesOrderRef
  return [
    ...(tasks.total ? [{ label: __('İlerleme'), value: `%${health.progressPercent ?? 0}`, sub: __('{done} / {total} görev bitti', { done: tasks.done, total: tasks.total }), meter: { value: health.progressPercent ?? 0, variant: 'primary' } }] : []),
    {
      label: __('Onaylı süre'),
      value: __('{hours} saat', { hours: hourText(b.usedHours, 2) }),
      ...(b.hoursPercent !== null
        ? { sub: __('Bütçe {budgetHours} saat · %{hoursPercent}', { budgetHours: hourText(b.budgetHours, 2), hoursPercent: b.hoursPercent }), meter: meter(b.hoursPercent, b.alertPercent) }
        : { sub: Number(b.pendingHours) ? __('{hours} saat onayda', { hours: hourText(b.pendingHours, 2) }) : '' }),
    },
    ...(b.cost !== null
      ? [{ label: __('Maliyet'), value: money(b.cost), ...(b.amountPercent !== null ? { sub: __('Bütçe {currencyCode} · %{amountPercent}', { currencyCode: money(b.budgetAmount!), amountPercent: b.amountPercent }), meter: meter(b.amountPercent, b.alertPercent) } : {}) }]
      : []),
    ...(billed ? [{ label: __('Fatura bekleyen'), value: money(b.unbilledAmount), sub: contract ? __('Sözleşme {amount} · faturalanan {invoiced}', { amount: money(contract.amount), invoiced: money(contract.invoiced) }) : __('Faturalanan {currencyCode}', { currencyCode: money(b.invoicedAmount) }) }] : []),
  ]
}

/** Yalnızca bu durumda yapılabilen geçişler. Kapanış kendi sayfasından yapılır: önce nelerin açık kaldığı görülür. */
async function actionsOf(ctx: HttpRequestContext, project: ProjectDto) {
  const ready = ProjectMachine.transitions.filter((t) => (t.from as readonly string[]).includes(project.status))
  const allowed = await Promise.all(ready.map((t) => ctx.can(`project.project.${t.id}`)))
  return ready.filter((_t, i) => allowed[i]).map((t) => ({ id: t.id, text: t.id === 'start' && project.status === 'on_hold' ? __('Devam ettir') : t.label, url: ctx.url(t.id === 'close' ? 'projects.closing' : `projects.${t.id}`, { id: project.id }), link: t.id === 'close' }))
}

function tabsOf(ctx: HttpRequestContext, project: ProjectDto, health: ProjectHealthDto, can: SignalRights, active: HubTab) {
  const tab = (id: HubTab, label: string, route: string, count?: number) => ({ id, label, href: ctx.url(route, { id: project.id }), active: id === active, ...(count ? { count } : {}) })
  return [
    tab('overview', __('Genel bakış'), 'projects.show'),
    ...(can.tasks ? [tab('tasks', __('Görevler'), 'projects.tasks', health.tasks.total - health.tasks.done), tab('plan', __('Plan'), 'projects.plan')] : []),
    ...(can.team ? [tab('team', __('Ekip'), 'projects.team', health.members)] : []),
    ...(can.time ? [tab('time', __('Zaman'), 'projects.time', health.waitingTime)] : []),
    ...(can.billing ? [tab('billing', project.billingType === 'internal' ? __('Masraflar') : __('Faturalama'), 'projects.billing')] : []),
    tab('details', __('Proje bilgileri'), 'projects.details'),
  ]
}

export interface ProjectHead {
  readonly health: ProjectHealthDto
  readonly can: SignalRights
  readonly head: Readonly<Record<string, unknown>>
}

export async function projectHead(ctx: HttpRequestContext, project: ProjectDto, active: HubTab): Promise<ProjectHead> {
  const [[health], can, actions, customer, manager] = await Promise.all([
    ctx.queries.ask(ListProjectHealth, { ids: [project.id] }),
    signalRights(ctx),
    actionsOf(ctx, project),
    linkName(ctx, 'contactsPartner', project.partnerId),
    linkName(ctx, 'baseUser', project.managerUserId),
  ])
  const dates = [project.startDate, project.endDate].map(dmy)
  const tabs = tabsOf(ctx, project, health!, can, active)
  const billing = ProjectBillingTypeOptions.find((o) => o.value === project.billingType)?.label ?? ''
  return {
    health: health!,
    can,
    head: {
      id: project.id,
      version: project.version,
      number: project.code,
      title: project.name,
      badge: { text: statusLabel(project.status), variant: stateTone(ProjectMachine, project.status) },
      steps: processSteps(ProjectMachine, project.status),
      figs: figures(project, health!),
      meta: [
        ...(customer ? [{ icon: 'ti ti-building', text: customer }] : project.billingType === 'internal' ? [{ icon: 'ti ti-home', text: __('Şirket içi') }] : []),
        ...(manager ? [{ icon: 'ti ti-user', text: manager }] : []),
        ...(dates[0] || dates[1] ? [{ icon: 'ti ti-calendar', text: `${dates[0] || '…'} - ${dates[1] || '…'}` }] : []),
        ...(project.billingType === 'internal' ? [] : [{ icon: 'ti ti-file-text', text: billing }]),
      ],
      tabs,
      actions,
      current: tabs.find((t) => t.active)?.label ?? __('Projeyi kapat'),
      links: { index: ctx.url('projects.index'), show: ctx.url('projects.show', { id: project.id }) },
    },
  }
}
