/** Bordronun günü (ADR-0085): açılacak ay, kurulum eksikleri, biten ayların kalan işleri. Her konu kendi iznine uyar. */
import { __, dateText } from '@atlas/kernel'
import { localDate, shiftMonth, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetPayrollAgenda, ParameterNameOptions, type PayrollAgendaDto, type PayrollTodoDto } from '../contracts/index.ts'
import { monthEnd, monthStart } from '../domain/calendar.ts'
import type { Legal } from '../domain/legal.ts'
import { nextMonth } from '../domain/monthly-work.ts'
import type { PayrollDeps, Person } from './deps.ts'
import { legalReader } from './legal-values.ts'
import { checkPeriod } from './payroll-run.ts'
import { names, periodJourney } from './period-journey.ts'
import { monthPeople } from './timesheet-fill.ts'
import { isBelowMinimum } from './wage-bulk.ts'
import { contractAt } from './year-base.ts'

/** Biten ayların kalan işleri bu kadar dönem geriye aranır. */
const RECENT = 2
const TONES = ['danger', 'warning', 'info']

/** Bir kez girilmiş, ama bugün ya da gelecek ay geçerli değeri kalmamış parametrelerin adları */
export async function expiringParameters({ t }: PayrollDeps, today: string): Promise<string[]> {
  const read = await legalReader(t)
  const known = new Set((await t.parameters.find()).map((p) => p.name))
  const codes = ParameterNameOptions.map((o) => o.value)
  const missing = (legal: Legal) => legal.missing(codes).filter((c) => known.has(c))
  const expired = new Set([...missing(read(today)), ...missing(read(monthEnd(shiftMonth(today.slice(0, 7), 1))))])
  return ParameterNameOptions.filter((o) => expired.has(o.value)).map((o) => o.label)
}

/** Ücreti hiç tanımlanmamış ve asgari ücretin altında kalan personel */
async function wageGaps(deps: PayrollDeps, people: readonly Person[], month: string) {
  const contracts = await deps.t.contracts.find()
  const legal = (await legalReader(deps.t))(monthStart(month))
  const without: string[] = []
  const below: string[] = []
  const hours = (await deps.t.settings.findOne({}))?.monthly_hours
  for (const p of people) {
    const c = contractAt(contracts, p.employeeId, monthEnd(month))
    if (!c) without.push(p.name)
    else if (isBelowMinimum(c, legal, hours)) below.push(p.name)
  }
  return { without, below }
}

export const agendaHandler = (deps: PayrollDeps): QueryHandlerRegistration<Record<string, never>, PayrollAgendaDto> => ({
  query: GetPayrollAgenda,
  access: { permission: 'payroll.workspace.read' },
  async handle(_input, ctx) {
    const { t } = deps
    const today = localDate(ctx.now())
    const month = today.slice(0, 7)
    const can = (p: string) => ctx.can(p)
    const everyone = (await can('hr.employee.read-all')) && (await can('hr.employment.read')) && (await can('hr.leave-request.read-all'))
    const [seePeriods, openPeriods, seeContracts, bulk, seeParameters, loadPack, addItem, seeExits] = await Promise.all(
      ['payroll.period.read', 'payroll.period.create', 'payroll.contract.read', 'payroll.contract.bulk', 'payroll.parameter.read', 'payroll.parameter.create', 'payroll.item.create', 'payroll.termination.read'].map(can)
    )
    const todos: PayrollTodoDto[] = []
    const add = (tone: PayrollTodoDto['tone'], title: string, detail: string, href: string, action: string) => todos.push({ tone, title, detail, href, action })

    const periods = seePeriods ? await t.periods.find({}, { orderBy: [['month', 'desc']] }) : []
    const waiting = periods.filter((p) => p.status !== 'posted').reverse()
    const current = waiting[0] ?? periods[0]
    const check = current?.status === 'open' && everyone ? await checkPeriod(deps, ctx, current) : null
    const people = everyone ? await monthPeople(deps, month) : []

    if (loadPack && !(await t.parameters.count())) add('danger', __('Yasal parametreleri yükleyin'), __('Asgari ücret, prim oranları ve vergi dilimleri olmadan bordro hesaplanmaz.'), '/payroll/parameters', __('Parametreleri aç'))
    if (addItem && !(await t.items.count())) add('info', __('Ödeme ve kesinti türlerini hazırlayın'), __('Prim, yol, yemek ve sendika aidatı gibi türler hazır listeden eklenir.'), '/payroll/items', __('Türleri aç'))
    if (seeContracts && people.length) {
      const { without, below } = await wageGaps(deps, people, month)
      if (without.length) add('danger', __('{count} kişinin ücreti tanımlı değil', { count: without.length }), names(without), bulk ? '/payroll/contracts/import' : '/payroll/contracts', bulk ? __('Ücretleri aktar') : __('Ücretlere bak'))
      if (below.length) add('danger', __('{count} kişinin ücreti asgari ücretin altında', { count: below.length }), names(below), bulk ? '/payroll/contracts/raise' : '/payroll/contracts', bulk ? __('Toplu zam yap') : __('Ücretlere bak'))
    }
    const last = periods[0]?.month
    const due = last ? (waiting.length || nextMonth(last) > month ? '' : nextMonth(last)) : month
    if (due && openPeriods && seePeriods) add(due < month ? 'warning' : 'info', __('{month} bordro dönemini açın', { month: dateText(due) }), __('Puantaj, çalışma takvimi ve izinlerden kendiliğinden dolar.'), `/payroll/periods/new?month=${due}`, __('Dönemi aç'))

    for (const p of periods.filter((x) => x.status === 'posted' && x.id !== current?.id).slice(0, RECENT))
      for (const s of await periodJourney(deps, ctx, p, null))
        if (s.state === 'late' || s.state === 'todo') add(s.state === 'late' ? 'danger' : 'warning', `${dateText(p.month)}: ${s.title}`, s.detail, s.href, s.action)
    const drafts = seeExits ? await t.terminations.find({ status: 'draft' }) : []
    if (drafts.length) add('warning', __('{count} çıkış hesabı taslakta bekliyor', { count: drafts.length }), names(await Promise.all(drafts.slice(0, 5).map((x) => deps.s.employeeName(x.employee_id)))), drafts.length === 1 ? `/payroll/terminations/${drafts[0]!.id}` : '/payroll/terminations?view=open', __('Hesaplara bak'))
    const expiring = seeParameters ? await expiringParameters(deps, today) : []
    if (expiring.length) add('warning', __('Yenilenecek yasal parametre: {list}', { list: expiring.join(', ') }), __('Gelecek ay geçerli değeri yok; yayımlanınca girin.'), '/payroll/parameters', __('Parametreleri aç'))

    const inMonth = (date: string | null): date is string => !!date?.startsWith(month)
    return {
      todos: todos.sort((a, b) => TONES.indexOf(a.tone) - TONES.indexOf(b.tone)),
      period: current ? { id: current.id, month: current.month, status: current.status, netTotal: current.net_total, costTotal: current.cost_total, employeeCount: current.employee_count } : null,
      steps: current ? await periodJourney(deps, ctx, current, check) : [],
      blockers: check?.blockers ?? [],
      warnings: check?.warnings ?? [],
      pendingApprovals: periods.filter((p) => p.status === 'pending_approval').length,
      hired: people.flatMap((p) => p.employments.filter((e) => inMonth(e.startDate)).map((e) => ({ name: p.name, date: e.startDate }))),
      left: people.flatMap((p) => p.employments.filter((e) => inMonth(e.endDate)).map((e) => ({ name: p.name, date: e.endDate! }))),
      nextMonth: due,
    }
  },
})
