/** Projenin dikkat isteyen konularının metni ve çözüldüğü ekran; proje sayfası ile çalışma alanı aynı listeyi gösterir. */
import { __ } from '@atlas/kernel'
import type { HttpRequestContext } from '@atlas/sdk'
import type { ProjectDto, ProjectHealthDto } from '../../contracts/index.ts'
import { tabUrl } from './place.ts'
import { dmy, moneyText } from './time-view.ts'

export interface Todo {
  readonly tone: 'danger' | 'warning' | 'info'
  readonly title: string
  readonly detail: string
  /** İşi yapma izni yoksa null: konu yine görünür */
  readonly action: { readonly text: string; readonly href: string } | null
}

export interface SignalRights {
  readonly update: boolean
  readonly close: boolean
  readonly tasks: boolean
  readonly team: boolean
  readonly time: boolean
  readonly approve: boolean
  readonly invoice: boolean
  readonly billing: boolean
}

export async function signalRights(ctx: HttpRequestContext): Promise<SignalRights> {
  const [update, close, tasks, team, time, approve, invoice, milestones, bills, expenses] = await Promise.all(
    [
      'project.project.update',
      'project.project.close',
      'project.task.read',
      'project.member.read',
      'project.timesheet.read',
      'project.timesheet.approve',
      'project.timesheet.invoice',
      'project.milestone.read',
      'project.progress-bill.read',
      'project.expense.read',
    ].map((p) => ctx.can(p))
  )
  return { update: !!update, close: !!close, tasks: !!tasks, team: !!team, time: !!time, approve: !!approve, invoice: !!invoice, billing: !!(milestones || bills || expenses || invoice) }
}

export function todosOf(ctx: HttpRequestContext, project: ProjectDto, health: ProjectHealthDto, can: SignalRights): Todo[] {
  const { tasks, budget, contract } = health
  const to = (allowed: boolean, text: string, href: string) => (allowed ? { text, href } : null)
  const tab = (name: Parameters<typeof tabUrl>[2]) => tabUrl(ctx, project.id, name)
  const money = (v: string) => moneyText(v, project.currencyCode)
  const percent = Math.max(budget.hoursPercent ?? 0, budget.amountPercent ?? 0)
  const spent = (budget.amountPercent ?? -1) > (budget.hoursPercent ?? -1) ? __('Tutar bütçesinin %{percent} kadarı harcandı.', { percent }) : __('Süre bütçesinin %{percent} kadarı kullanıldı.', { percent })
  // Fatura konuları, faturayla ya da projeyle ilgilenmeyen ekip üyesinin işi değildir.
  const billing = new Set(['ready-to-invoice', 'rate-missing', 'milestones-unplanned'])
  return health.signals.filter((s) => can.invoice || can.update || !billing.has(s.code)).map(({ code, tone }): Todo => {
    switch (code) {
      case 'overdue':
        return { tone, title: __('Bitiş tarihi geçti'), detail: __('Planlanan bitiş {date}, {open} görev hâlâ açık.', { date: dmy(project.endDate), open: tasks.total - tasks.done }), action: to(can.update, __('Tarihi güncelle'), ctx.url('projects.details', { id: project.id })) }
      case 'tasks-late':
        return { tone, title: __('{late} görev gecikti', { late: tasks.late }), detail: __('Termini geçmiş, henüz bitmemiş görevler var.'), action: to(can.tasks, __('Görevlere bak'), tab('tasks')) }
      case 'milestones-late':
        return { tone, title: __('{late} kilometre taşının tarihi geçti', { late: health.lateMilestones }), detail: __('Ulaşıldıysa işaretleyin, ulaşılmadıysa tarihini güncelleyin.'), action: to(can.billing, __('Kilometre taşlarını aç'), tab('billing')) }
      case 'budget-over':
        return { tone, title: __('Bütçe aşıldı'), detail: spent, action: to(can.time, __('Harcanan zamanı incele'), tab('time')) }
      case 'budget-alert':
        return { tone, title: __('Bütçe dolmak üzere'), detail: spent, action: to(can.time, __('Harcanan zamanı incele'), tab('time')) }
      case 'behind':
        return { tone, title: __('İş takvimin gerisinde'), detail: __('Sürenin %{elapsed} kadarı geçti, işin %{progress} kadarı bitti.', { elapsed: health.elapsedPercent ?? 0, progress: health.progressPercent ?? 0 }), action: to(can.tasks, __('Planı gözden geçir'), tab('plan')) }
      case 'time-waiting':
        return { tone, title: __('{waiting} zaman kaydı onay bekliyor', { waiting: health.waitingTime }), detail: __('Onaylanmayan zaman bütçeye ve faturaya girmez.'), action: can.approve ? to(can.time, __('Zamanı onayla'), tab('time')) : to(can.time, __('Zamana bak'), tab('time')) }
      case 'ready-to-invoice':
        return {
          tone,
          title: __('{amount} faturalanabilir', { amount: money(budget.unbilledAmount) }),
          detail: project.billingType === 'time_material' ? __('Onaylı zaman ve masraflar faturaya hazır.') : __('Ulaşılan kilometre taşı, onaylı hakediş ya da masraf faturaya hazır.'),
          action: project.billingType === 'time_material' ? to(can.invoice, __('Zamanı faturala'), `${ctx.url('billing.index')}?projectId=${project.id}`) : to(can.billing, __('Faturalamaya geç'), tab('billing')),
        }
      case 'rate-missing':
        return { tone, title: __('Saat ücreti eksik'), detail: __('Onaylı zamanın bir kısmı ücreti olmadığı için faturalanamıyor.'), action: to(can.team, __('Ücretleri gir'), tab('team')) }
      case 'milestones-unplanned':
        return { tone, title: __('Sözleşme bedelinin {amount} kadarı plansız', { amount: money(contract?.unplanned ?? '0') }), detail: __('Bu tutar hiçbir kilometre taşına bağlı değil; faturası unutulabilir.'), action: to(can.billing, __('Kilometre taşı ekle'), tab('billing')) }
      case 'tasks-unassigned':
        return { tone, title: __('{unassigned} görevin sorumlusu yok', { unassigned: tasks.unassigned }), detail: __('Sorumlusu olmayan iş kimsenin listesinde görünmez.'), action: to(can.tasks, __('Görevlere bak'), tab('tasks')) }
      case 'tasks-unplanned':
        return { tone, title: __('{unplanned} görevin termini yok', { unplanned: tasks.unplanned }), detail: __('Tarihi olmayan iş planda ve kapasitede görünmez.'), action: to(can.tasks, __('Planı aç'), tab('plan')) }
      case 'ready-to-close':
        return { tone, title: __('Bütün görevler bitti'), detail: __('Bekleyen onay ve fatura yok; proje kapatılabilir.'), action: to(can.close, __('Kapanışa geç'), ctx.url('projects.closing', { id: project.id })) }
    }
  })
}

const LEVEL_TONES = { good: 'success', risk: 'warning', critical: 'danger' } as const
/** Listelerdeki sağlık rozeti; yalnızca yürüyen projede anlamlıdır */
export function healthBadge(project: Pick<ProjectDto, 'status'>, health: ProjectHealthDto | undefined): { text: string; variant: string } | null {
  if (!health || (project.status !== 'active' && project.status !== 'on_hold')) return null
  const text = { good: __('Yolunda'), risk: __('Riskli'), critical: __('Müdahale gerekli') }[health.level]
  return { text, variant: LEVEL_TONES[health.level] }
}
