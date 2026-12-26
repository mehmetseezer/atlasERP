/** Belge takibi, vardiya planı, organizasyon şeması, zimmet tutanağı ve "Bilgilerim" ekranları. */
import { localDate, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  AssetIssueCategoryOptions,
  DocumentStateOptions,
  ExpenseMachine,
  GetAssetHandover,
  GetMyStaff,
  GetOrgChart,
  GetShiftPlan,
  LeaveRequestMachine,
  ListDocumentGaps,
  UpdateMyContact,
  type DocumentGapDto,
  type OrgUnitDto,
  type ShiftPlanCellDto,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const addDays = (date: string, by: number) => new Date(Date.parse(date) + by * 86_400_000).toISOString().slice(0, 10)
/** Adres çubuğundaki bozuk tarih yok sayılır; bu hafta açılır. */
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && addDays(v, 0) === v
const DAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar']
const money = (v: string) => `${Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`
const GAP_TONE = { missing: 'danger', expired: 'danger', expiring: 'warning' } as const
const gapView = (g: DocumentGapDto) => ({ ...g, until: dmy(g.validUntil), badge: { text: DocumentStateOptions.find((o) => o.value === g.state)!.label, variant: GAP_TONE[g.state] } })
const cellView = (c: ShiftPlanCellDto) => ({ code: c.shift?.name ?? '', hours: c.shift?.hours ?? '', onLeave: c.onLeave, holiday: c.holiday })
const stateLabel = (machine: { readonly states: ReadonlyArray<{ readonly id: string; readonly label: string }> }, id: string) => machine.states.find((s) => s.id === id)?.label ?? id

/** Eksik, süresi dolmuş ve dolacak belgeler */
export async function documents(ctx: HttpRequestContext): Promise<HttpResponse> {
  const rows = await ctx.queries.ask(ListDocumentGaps, {})
  const state = DocumentStateOptions.find((o) => o.value === ctx.query.state)?.value
  const canCreate = await ctx.can('hr.employee-document.create')
  return respond.view('hr::staff/documents', {
    rows: rows.filter((r) => !state || r.state === state).map(gapView),
    state: state ?? '',
    tiles: DocumentStateOptions.map((o) => ({
      title: o.label,
      value: String(rows.filter((r) => r.state === o.value).length),
      icon: 'ti ti-file-alert',
      color: GAP_TONE[o.value],
      highlight: o.value === state,
      href: ctx.url('document-gaps.index') + (o.value === state ? '' : `?state=${o.value}`),
    })),
    canCreate,
    links: {
      all: ctx.url('employee-documents.index'),
      employee: (id: string) => ctx.url('employees.show', { id }),
      document: (id: string) => ctx.url('employee-documents.show', { id }),
      create: (g: DocumentGapDto) => `${ctx.url('employee-documents.new')}?employeeId=${g.employeeId}&typeId=${g.typeId}`,
    },
  })
}

/** Haftalık vardiya planı */
export async function shifts(ctx: HttpRequestContext): Promise<HttpResponse> {
  const asked = str(ctx.query.date)
  const plan = await ctx.queries.ask(GetShiftPlan, isDate(asked) ? { date: asked } : {})
  const to = (date: string) => `${ctx.url('shift-plan.index')}?date=${date}`
  const today = localDate(new Date())
  return respond.view('hr::staff/shift-plan', {
    range: `${dmy(plan.from)} - ${dmy(plan.days.at(-1)!)}`,
    days: plan.days.map((d, i) => ({ name: DAYS[i], date: dmy(d), today: d === today })),
    rows: plan.rows.map((r) => ({ ...r, cells: r.cells.map(cellView) })),
    canCreate: await ctx.can('hr.shift-assignment.create'),
    links: {
      previous: to(addDays(plan.from, -7)),
      current: ctx.url('shift-plan.index'),
      next: to(addDays(plan.from, 7)),
      assignments: ctx.url('shift-assignments.index'),
      create: (employeeId = '') => `${ctx.url('shift-assignments.new')}?startDate=${plan.from}${employeeId ? `&employeeId=${employeeId}` : ''}`,
    },
  })
}

/** Üst departmanından alta doğru sıralı liste; üstü olmayan ya da döngüdeki departman da kaybolmaz. */
function ordered(units: readonly OrgUnitDto[]): Array<OrgUnitDto & { depth: number }> {
  const out: Array<OrgUnitDto & { depth: number }> = []
  const left = new Map(units.map((u) => [u.id, u]))
  const walk = (unit: OrgUnitDto, depth: number) => {
    if (!left.delete(unit.id)) return
    out.push({ ...unit, depth })
    for (const child of units) if (child.parentId === unit.id) walk(child, depth + 1)
  }
  for (const u of units) if (!u.parentId || !units.some((x) => x.id === u.parentId)) walk(u, 0)
  for (const u of [...left.values()]) walk(u, 0)
  return out
}

export async function organization(ctx: HttpRequestContext): Promise<HttpResponse> {
  const units = ordered(await ctx.queries.ask(GetOrgChart, {}))
  return respond.view('hr::staff/organization', {
    units: units.map((u) => ({
      ...u,
      open: u.positions.flatMap((p) => (p.headcount !== null && p.headcount > p.filled ? [`${p.title}: ${p.headcount - p.filled} açık`] : [])),
    })),
    people: units.reduce((n, u) => n + u.people.length, 0),
    links: { department: (id: string) => ctx.url('departments.show', { id }), index: ctx.url('departments.index') },
  })
}

/** Zimmet teslim tutanağı, A4 çıktı */
export async function handover(ctx: HttpRequestContext): Promise<HttpResponse> {
  const d = await ctx.queries.ask(GetAssetHandover, { id: ctx.params.id! })
  const facts = (rows: ReadonlyArray<readonly [string, string]>) => rows.filter(([, value]) => value).map(([label, value]) => ({ label, value }))
  const a = d.asset
  return respond.view('hr::staff/handover', {
    company: d.company,
    title: a.status === 'returned' ? 'Zimmet iade tutanağı' : 'Zimmet teslim tutanağı',
    returned: a.status === 'returned',
    employee: facts([['Personel', d.employeeName], ['Sicil no', d.employeeNumber], ['Departman', d.department], ['Pozisyon', d.position]]),
    record: facts([['Tutanak no', a.number], ['Teslim tarihi', dmy(a.issuedOn)], ['İade edilecek', dmy(a.dueOn)], ['İade tarihi', dmy(a.returnedOn)]]),
    goods: facts([
      ['Varlık', a.item],
      ['Tür', AssetIssueCategoryOptions.find((o) => o.value === a.category)?.label ?? ''],
      ['Demirbaş no', a.assetRef],
      ['Seri no', a.serialNo],
      ['Teslim durumu', a.issueCondition],
      ['İade durumu', a.returnCondition],
      ['Not', a.notes],
    ]),
    issuer: d.issuedBy,
    employeeName: d.employeeName,
    back: ctx.url('asset-issues.show', { id: a.id }),
  })
}

async function mine(ctx: HttpRequestContext, extra: { failure?: FormFailure; saved?: string; values?: Record<string, string> }, status?: number): Promise<HttpResponse> {
  const me = await ctx.queries.ask(GetMyStaff, {})
  if (!me) return respond.view('hr::staff/me', { me: null, ...extra }, status)
  const [canLeave, canExpense] = await Promise.all([ctx.can('hr.leave-request.create'), ctx.can('hr.expense.create')])
  const [seeLeave, seeExpense] = await Promise.all([ctx.can('hr.leave-request.read'), ctx.can('hr.expense.read')])
  const e = me.employee
  return respond.view(
    'hr::staff/me',
    {
      me: { name: e.name, number: e.number, version: e.version },
      card: [
        ['Sicil no', e.number],
        ['Departman', me.department],
        ['Pozisyon', me.position],
        ['Yönetici', me.manager],
        ['İşe giriş', dmy(e.hiredOn)],
      ].map(([label, value]) => ({ label, value: value || 'Belirtilmemiş' })),
      tiles: [
        { title: 'Kalan yıllık izin (gün)', value: String(me.balance.remaining), icon: 'ti ti-calendar-event' },
        { title: 'Onay bekleyen izin (gün)', value: String(me.balance.pending), icon: 'ti ti-hourglass' },
        { title: 'Üzerimdeki zimmet', value: String(me.assets.length), icon: 'ti ti-device-laptop' },
        { title: 'Eksik ya da süresi dolan belge', value: String(me.gaps.length), icon: 'ti ti-file-alert', color: 'warning' },
      ],
      values: extra.values ?? { phone: e.phone, address: e.address, emergencyName: e.emergencyName, emergencyPhone: e.emergencyPhone },
      week: me.week.map((c, i) => ({ day: DAYS[i], date: dmy(c.date), ...cellView(c) })),
      leaves: me.leaveRequests.map((l) => ({
        text: l.number,
        href: seeLeave ? ctx.url('leave-requests.show', { id: l.id }) : '',
        cells: [l.typeName, dmy(l.startDate), dmy(l.endDate), l.days ?? ''],
        badge: { text: stateLabel(LeaveRequestMachine, l.status), variant: stateTone(LeaveRequestMachine, l.status) },
      })),
      expenses: me.expenses.map((x) => ({
        text: x.number,
        href: seeExpense ? ctx.url('expenses.show', { id: x.id }) : '',
        cells: [x.subject, money(x.amountTotal)],
        badge: { text: stateLabel(ExpenseMachine, x.status), variant: stateTone(ExpenseMachine, x.status) },
      })),
      documents: me.documents.map((d) => ({ name: d.typeName, issued: dmy(d.issuedOn), until: dmy(d.validUntil) || 'Süresiz' })),
      gaps: me.gaps.map(gapView),
      assets: me.assets.map((a) => ({ number: a.number, item: a.item, serial: a.serialNo || a.assetRef, issued: dmy(a.issuedOn), due: dmy(a.dueOn) })),
      ...extra,
      links: {
        contact: ctx.url('me.update'),
        leave: canLeave ? `${ctx.url('leave-requests.new')}?employeeId=${e.id}` : '',
        expense: canExpense ? `${ctx.url('expenses.new')}?employeeId=${e.id}` : '',
      },
    },
    status
  )
}

export const me = (ctx: HttpRequestContext) => mine(ctx, ctx.query.saved === '1' ? { saved: 'İletişim bilgileriniz güncellendi.' } : {})

export async function updateMe(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = { phone: str(ctx.body.phone), address: str(ctx.body.address), emergencyName: str(ctx.body.emergencyName), emergencyPhone: str(ctx.body.emergencyPhone) }
  try {
    await ctx.commands.dispatch(UpdateMyContact, { version: Number(ctx.body.version), ...values })
    return respond.redirect(`${ctx.url('me.show')}?saved=1`)
  } catch (error) {
    return mine(ctx, { failure: formFailure(error), values }, 422)
  }
}
