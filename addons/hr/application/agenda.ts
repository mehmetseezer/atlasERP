/** İK'nın günü (ADR-0083): çalışma alanının yapılacakları. Her konu kendi iznine ve "kendisi ve ekibi" kuralına uyar. */
import { __, dateText } from '@atlas/kernel'
import { localDate, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetHrAgenda, SgkFilingKindOptions, type HrAgendaDto, type HrTodoDto, type SgkFilingDto } from '../contracts/index.ts'
import { addDays } from '../domain/leave.ts'
import type { AccountSource } from './journey.ts'
import { canDecide, visibleEmployee } from './people.ts'
import type { EmployeeRow, StaffTables } from './rows.ts'
import { sgkFilings } from './sgk-filings.ts'
import { documentGaps } from './staff-queries.ts'

const SGK_DAYS = 7
const SOON_DAYS = 14
export const CONTRACT_DAYS = 30
const CELEBRATION_DAYS = 7
/** Listeyi tek konu doldurmasın */
const MAX_EACH = 3
const TONES = ['danger', 'warning', 'info']
/** Ekimden sonra gelecek yılın tatilleri de aranır. */
const NEXT_YEAR_MONTH = '11'

const daysTo = (today: string, date: string) => Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000)
const when = (today: string, date: string): string => {
  const n = daysTo(today, date)
  return n < 0 ? __('{days} gün geçti', { days: -n }) : n === 0 ? __('bugün') : n === 1 ? __('yarın') : __('{days} gün sonra', { days: n })
}
const names = (all: readonly string[]): string => [all.slice(0, 4).join(', '), all.length > 4 ? __('ve {count} kişi daha', { count: all.length - 4 }) : ''].filter(Boolean).join(' ')
const kindName = (f: SgkFilingDto) => SgkFilingKindOptions.find((o) => o.value === f.kind)!.label

/** Yıl içindeki bir sonraki tekrar; 29 Şubat artık olmayan yılda 1 Mart'ta anılır. */
function nextYearly(date: string, today: string): string {
  const inYear = (year: number) => {
    const d = `${year}${date.slice(4)}`
    return addDays(d.endsWith('02-29') && new Date(Date.UTC(year, 1, 29)).getUTCMonth() !== 1 ? `${year}-03-01` : d, 0)
  }
  const year = Number(today.slice(0, 4))
  return inYear(year) >= today ? inYear(year) : inYear(year + 1)
}

export function agendaHandler(t: StaffTables, accounts: AccountSource): QueryHandlerRegistration<Record<string, never>, HrAgendaDto> {
  return {
    query: GetHrAgenda,
    access: { permission: 'hr.workspace.read' },
    async handle(_input, ctx) {
      const today = localDate(ctx.now())
      const can = (p: string) => ctx.can(`hr.${p}`)
      const [seePeople, seeJobs, seeLeave, decideLeave, seeExpense, decideExpense, seeDocuments, seeAssets, manageSgk, setup, manageHolidays] = await Promise.all(
        ['employee.read', 'employment.read', 'leave-request.read', 'leave-request.approve', 'expense.read', 'expense.approve', 'employee-document.read', 'asset-issue.read', 'sgk-filing.manage', 'settings.manage', 'holiday.create'].map(can)
      )
      const everyone = await t.employees.find({}, { orderBy: [['name', 'asc']] })
      const visible = await visibleEmployee(ctx, t)
      const people = seePeople ? everyone.filter(visible) : []
      const active = people.filter((e) => e.stage === 'active')
      const byId = new Map(people.map((e) => [e.id, e]))
      const todos: HrTodoDto[] = []
      const add = (tone: HrTodoDto['tone'], title: string, detail: string, href: string, action: string) => todos.push({ tone, title, detail, href, action })

      let sgk: HrAgendaDto['sgk'] = null
      if (manageSgk) {
        const all = await sgkFilings(t, today)
        const open = (all ?? []).filter((f) => f.state === 'late' || f.state === 'due')
        const late = open.filter((f) => f.state === 'late')
        sgk = { late: late.length, due: open.length - late.length }
        const urgent = open.filter((f) => daysTo(today, f.dueDate) <= SGK_DAYS)
        for (const f of urgent.slice(0, MAX_EACH)) add(f.state === 'late' ? 'danger' : 'warning', `${f.employeeName}: ${kindName(f)}`, __('Son gün {date}, {when}', { date: dateText(f.dueDate), when: when(today, f.dueDate) }), '/hr/sgk-filings', __('Bildirimleri aç'))
        if (urgent.length > MAX_EACH) add(late.length > MAX_EACH ? 'danger' : 'warning', __('{count} SGK bildirimi daha bekliyor', { count: urgent.length - MAX_EACH }), __('Son günü yakın olan önce sıralanır.'), '/hr/sgk-filings', __('Bildirimleri aç'))
        if (!all && setup) add('info', __('SGK bildirim takibini başlatın'), __('Başlangıç tarihi girilince giriş, çıkış ve rapor bildirimleri son günüyle burada görünür.'), '/hr/settings', __('Ayarları aç'))
      }
      const waiting = await waitingFor(t, ctx, everyone, !!(seeLeave && decideLeave), !!(seeExpense && decideExpense))
      if (waiting.leaves.length) {
        const soon = waiting.leaves.some((l) => l.start_date <= addDays(today, 2))
        add(soon ? 'warning' : 'info', __('{count} izin talebi kararınızı bekliyor', { count: waiting.leaves.length }), names(waiting.leaves.map((l) => `${waiting.name(l.employee_id)} (${dateText(l.start_date)})`)), waiting.leaves.length === 1 ? `/hr/leave-requests/${waiting.leaves[0]!.id}` : '/hr/leave-requests?status=submitted', __('Taleplere bak'))
      }
      if (waiting.expenses.length) add('info', __('{count} masraf talebi kararınızı bekliyor', { count: waiting.expenses.length }), names(waiting.expenses.map((x) => waiting.name(x.employee_id))), waiting.expenses.length === 1 ? `/hr/expenses/${waiting.expenses[0]!.id}` : '/hr/expenses?status=submitted', __('Taleplere bak'))

      if (seeJobs && seePeople) {
        const jobs = (await t.employments.select({ where: { status: { in: ['draft', 'active'] } }, orderBy: [['start_date', 'asc']] })).filter((j) => byId.has(j.employee_id))
        const page = (id: string) => `/hr/employments/${id}`
        const name = (id: string) => byId.get(id)?.name ?? ''
        const each = <T>(rows: readonly T[], one: (row: T) => void, rest: (count: number) => void) => {
          rows.slice(0, MAX_EACH).forEach(one)
          if (rows.length > MAX_EACH) rest(rows.length - MAX_EACH)
        }
        const more = (tone: HrTodoDto['tone'], title: string) => add(tone, title, '', '/hr/employments', __('Dönemlere bak'))
        const soon = addDays(today, SOON_DAYS)
        each(jobs.filter((j) => j.status === 'draft' && j.start_date <= soon), (j) => {
          const ready = j.start_date <= today
          add(ready ? 'warning' : 'info', ready ? __('{name} işe başlatılmayı bekliyor', { name: name(j.employee_id) }) : __('{name} işe başlayacak', { name: name(j.employee_id) }), `${dateText(j.start_date)}, ${when(today, j.start_date)}`, page(j.id), __('Listeyi aç'))
        }, (count) => more('info', __('{count} kişi daha işe başlayacak', { count })))
        each(jobs.filter((j) => j.status === 'active' && j.end_date && j.end_date <= soon), (j) => {
          const late = j.end_date! < today
          add(late ? 'danger' : j.end_date === today ? 'warning' : 'info', j.end_date! <= today ? __('{name}: çıkışı tamamlayın', { name: name(j.employee_id) }) : __('{name} işten ayrılacak', { name: name(j.employee_id) }), `${__('Son çalışma günü {date}', { date: dateText(j.end_date!) })}, ${when(today, j.end_date!)}`, page(j.id), __('Listeyi aç'))
        }, (count) => more('warning', __('{count} kişinin daha çıkışı var', { count })))
        const staying = jobs.filter((j) => j.status === 'active' && !j.end_date)
        each(staying.filter((j) => j.probation_end && j.probation_end >= today && j.probation_end <= soon), (j) => add('warning', __('{name}: deneme süresi bitiyor', { name: name(j.employee_id) }), `${dateText(j.probation_end!)}, ${when(today, j.probation_end!)}. ${__('Devam etmeyecekse bu tarihten önce bildirilmeli.')}`, page(j.id), __('Dönemi aç')), (count) => more('warning', __('{count} kişinin daha deneme süresi bitiyor', { count })))
        const fixed = staying.filter((j) => j.contract_type === 'fixed')
        each(fixed.filter((j) => j.contract_end && j.contract_end <= addDays(today, CONTRACT_DAYS)), (j) => add(j.contract_end! < today ? 'danger' : 'warning', __('{name}: belirli süreli sözleşme bitiyor', { name: name(j.employee_id) }), `${dateText(j.contract_end!)}, ${when(today, j.contract_end!)}. ${__('Yenileyin, belirsiz süreliye çevirin ya da çıkışı planlayın.')}`, page(j.id), __('Dönemi aç')), (count) => more('warning', __('{count} sözleşme daha bitiyor', { count })))
        const endless = fixed.filter((j) => !j.contract_end)
        if (endless.length) add('info', __('{count} belirli süreli sözleşmenin bitişi girilmemiş', { count: endless.length }), names(endless.map((j) => name(j.employee_id))), page(endless[0]!.id), __('Dönemi aç'))
      }
      if (seeDocuments && active.length) {
        const gaps = await documentGaps(t, active, today)
        const urgent = gaps.filter((g) => g.state !== 'expiring')
        if (urgent.length) add('warning', __('{count} özlük belgesi eksik ya da süresi dolmuş', { count: urgent.length }), names([...new Set(urgent.map((g) => g.employeeName))]), '/hr/document-gaps', __('Belgelere bak'))
        else if (gaps.length) add('info', __('{count} belgenin süresi 30 gün içinde doluyor', { count: gaps.length }), names([...new Set(gaps.map((g) => g.employeeName))]), '/hr/document-gaps?state=expiring', __('Belgelere bak'))
      }
      const gone = people.filter((e) => e.stage === 'terminated')
      if (seeAssets && seePeople) {
        const issued = (await t.assetIssues.find({ status: 'issued' })).filter((a) => byId.has(a.employee_id))
        const kept = issued.filter((a) => byId.get(a.employee_id)!.stage === 'terminated')
        const late = issued.filter((a) => a.due_on && a.due_on < today && !kept.includes(a))
        if (kept.length) add('danger', __('Ayrılan personelde {count} zimmet kaldı', { count: kept.length }), names(kept.map((a) => `${byId.get(a.employee_id)!.name} (${a.item})`)), `/hr/asset-issues/${kept[0]!.id}`, __('Zimmeti aç'))
        if (late.length) add('warning', __('{count} zimmetin iade günü geçti', { count: late.length }), names(late.map((a) => `${byId.get(a.employee_id)!.name} (${a.item})`)), `/hr/asset-issues/${late[0]!.id}`, __('Zimmeti aç'))
      }
      if (seeJobs && gone.some((e) => e.user_id)) {
        const users = await accounts.activeUserIds()
        const open = gone.filter((e) => e.user_id && users?.has(e.user_id))
        if (open.length) add('danger', __('Ayrılan {count} kişinin sistem hesabı açık', { count: open.length }), names(open.map((e) => e.name)), `/base/users/${open[0]!.user_id}`, __('Kullanıcıyı aç'))
      }
      if (manageHolidays) {
        const years = new Set((await t.holidays.find({})).map((h) => h.date.slice(0, 4)))
        const year = Number(today.slice(0, 4))
        const missing = [String(year), ...(today.slice(5, 7) >= NEXT_YEAR_MONTH ? [String(year + 1)] : [])].find((y) => !years.has(y))
        if (missing) add('warning', __('{year} resmî tatilleri girilmemiş', { year: missing }), __('Tatiller girilmezse izin günleri fazla sayılır.'), '/hr/holidays', __('Tatilleri aç'))
      }
      const away = seeLeave && seePeople ? (await t.leaveRequests.select({ where: { status: 'approved', start_date: { before: addDays(today, 1) }, end_date: { from: today } } })).filter((r) => byId.has(r.employee_id)) : null
      const limit = addDays(today, CELEBRATION_DAYS)
      const yearly = (e: EmployeeRow, kind: 'birthday' | 'anniversary', from: string) => {
        const date = nextYearly(from, today)
        const years = Number(date.slice(0, 4)) - Number(from.slice(0, 4))
        return date <= limit && years > 0 ? [{ employeeId: e.id, name: e.name, date, kind, years }] : []
      }
      return {
        todos: todos.sort((a, b) => TONES.indexOf(a.tone) - TONES.indexOf(b.tone)),
        headcount: seePeople ? active.length : null,
        away: away && away.map((r) => ({ employeeId: r.employee_id, name: byId.get(r.employee_id)!.name, until: r.end_date, halfDay: r.half_day === 1 })).sort((a, b) => a.name.localeCompare(b.name, 'tr')),
        waiting: waiting.leaves.length + waiting.expenses.length,
        sgk,
        celebrations: active.flatMap((e) => [...yearly(e, 'birthday', e.birth_date), ...(e.hired_on ? yearly(e, 'anniversary', e.hired_on) : [])]).sort((a, b) => a.date.localeCompare(b.date)),
      }
    },
  }
}

/** Kullanıcının onaylayıp reddedebileceği talepler; onay kuralına takılanlar Onay taleplerindedir. */
async function waitingFor(t: StaffTables, ctx: Pick<HandlerContext, 'principal' | 'can'>, everyone: readonly EmployeeRow[], leave: boolean, expense: boolean) {
  const byId = new Map(everyone.map((e) => [e.id, e]))
  const mine = async <R extends { employee_id: string; approver_user_id: string | null }>(rows: readonly R[], readAll: string): Promise<R[]> => {
    const out: R[] = []
    for (const r of rows) if (await canDecide(ctx, r, byId.get(r.employee_id), readAll)) out.push(r)
    return out
  }
  return {
    leaves: leave ? await mine(await t.leaveRequests.find({ status: 'submitted' }, { orderBy: [['start_date', 'asc']] }), 'hr.leave-request.read-all') : [],
    expenses: expense ? await mine(await t.expenses.find({ status: 'submitted' }, { orderBy: [['created_at', 'asc']] }), 'hr.expense.read-all') : [],
    name: (id: string) => byId.get(id)?.name ?? '',
  }
}
