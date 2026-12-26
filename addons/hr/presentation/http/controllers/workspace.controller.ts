/** İnsan kaynakları · Çalışma alanı: bekleyen izin ve masraf talepleri, süresi dolan belgeler ve bağlantılar. */
import {
  localDate,
  respond,
  workspaceList,
  type HttpRequestContext,
  type HttpResponse,
  type WorkspaceList,
  type WorkspaceTile,
} from '@atlas/sdk'
import { ExpenseMachine, LeaveRequestMachine, ListEmployeeDocuments, ListEmployees, ListExpenses, ListLeaveRequests } from '../../../contracts/index.ts'
// atlas:imports


const DAY = 86_400_000
const DOCUMENT_DAYS = 30
const dmy = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')
const money = (value: string) => Number(value).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const LINKS = [
  ['hr.self-service.use', 'me.show', 'Bilgilerim'],
  ['hr.employee.read', 'employees.index', 'Personeller'],
  ['hr.employment.read', 'employments.index', 'İstihdam dönemleri'],
  ['hr.leave-request.read', 'leave-requests.index', 'İzin talepleri'],
  ['hr.leave-entitlement.read', 'leave-entitlements.index', 'İzin hak edişleri'],
  ['hr.expense.read', 'expenses.index', 'Masraf talepleri'],
  ['hr.employee-document.read', 'employee-documents.index', 'Personel belgeleri'],
  ['hr.employee-document.read', 'document-gaps.index', 'Belge takibi'],
  ['hr.asset-issue.read', 'asset-issues.index', 'Zimmetler'],
  ['hr.shift-assignment.read', 'shift-plan.index', 'Vardiya planı'],
  ['hr.shift-assignment.read', 'shift-assignments.index', 'Vardiya atamaları'],
  ['hr.overview-page.read', 'pages.overview', 'İK panosu'],
] as const
const SETUP = [
  ['hr.department.read', 'organization.index', 'Organizasyon şeması'],
  ['hr.department.read', 'departments.index', 'Departmanlar'],
  ['hr.position.read', 'positions.index', 'Pozisyonlar'],
  ['hr.leave-type.read', 'leave-types.index', 'İzin türleri'],
  ['hr.holiday.read', 'holidays.index', 'Resmî tatiller'],
  ['hr.shift.read', 'shifts.index', 'Vardiyalar'],
  ['hr.expense-category.read', 'expense-categories.index', 'Masraf türleri'],
  ['hr.document-type.read', 'document-types.index', 'Belge türleri'],
  ['hr.document-requirement.read', 'document-requirements.index', 'Belge zorunlulukları'],
  ['hr.termination-code.read', 'termination-codes.index', 'Çıkış nedenleri (SGK)'],
] as const

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: WorkspaceTile[] = []
  const lists: WorkspaceList[] = []
  const linksOf = async (items: typeof LINKS | typeof SETUP): Promise<Array<{ label: string; href: string }>> => {
    const allowed = await Promise.all(items.map(([permission]) => ctx.can(permission)))
    return items.flatMap(([, route, label], i) => (allowed[i] ? [{ label, href: ctx.url(route) }] : []))
  }
  const [links, setup] = await Promise.all([linksOf(LINKS), linksOf(SETUP)])
  const today = localDate(new Date())
  const employees = (await ctx.can('hr.employee.read')) ? await ctx.queries.ask(ListEmployees, {}) : []
  const names = new Map(employees.map((e) => [e.id, e.name]))
  if (await ctx.can('hr.employee.read')) {
    const active = employees.filter((e) => !e.leftOn || e.leftOn >= today).length
    tiles.push({ title: 'Çalışan personel', value: String(active), icon: 'ti ti-users', href: ctx.url('employees.index') })
  }
  if (await ctx.can('hr.leave-request.read')) {
    const href = ctx.url('leave-requests.index')
    const requests = await ctx.queries.ask(ListLeaveRequests, {})
    const waiting = requests.filter((r) => r.status === 'submitted' || r.status === 'pending_approval').sort((a, b) => a.startDate.localeCompare(b.startDate))
    const away = requests.filter((r) => r.status === 'approved' && r.startDate <= today && r.endDate >= today)
    const row = (r: (typeof requests)[number]) => ({
      href: ctx.url('leave-requests.show', { id: r.id }),
      cells: [r.number, names.get(r.employeeId) ?? '', dmy(r.startDate), dmy(r.endDate), (r.days ?? '').replace('.', ','), LeaveRequestMachine.states.find((x) => x.id === r.status)?.label ?? r.status],
    })
    const heads = ['Talep', 'Personel', 'Başlangıç', 'Bitiş', '#Gün', 'Durum']
    tiles.push(
      { title: 'Bekleyen izin talepleri', value: String(waiting.length), icon: 'ti ti-calendar-event', href: '#leave', highlight: waiting.length > 0 },
      { title: 'Bugün izinli', value: String(away.length), icon: 'ti ti-calendar-user', href: '#away' }
    )
    lists.push(
      workspaceList('leave', 'Bekleyen izin talepleri', heads, waiting, row, { more: href, empty: 'Onay bekleyen izin talebi yok.' }),
      workspaceList('away', 'Bugün izinli', heads, away, row, { more: ctx.url('leave-requests.calendar'), empty: 'Bugün izinli personel yok.' })
    )
  }
  if (await ctx.can('hr.expense.read')) {
    const waiting = (await ctx.queries.ask(ListExpenses, {})).filter((e) => e.status === 'submitted' || e.status === 'pending_approval')
    tiles.push({ title: 'Bekleyen masraf talepleri', value: String(waiting.length), icon: 'ti ti-receipt-2', href: '#expenses', highlight: waiting.length > 0 })
    lists.push(
      workspaceList(
        'expenses',
        'Bekleyen masraf talepleri',
        ['Talep', 'Personel', 'Konu', 'Durum', '#Tutar'],
        waiting,
        (e) => ({
          href: ctx.url('expenses.show', { id: e.id }),
          cells: [e.number, names.get(e.employeeId) ?? '', e.subject, ExpenseMachine.states.find((x) => x.id === e.status)?.label ?? e.status, money(e.amountTotal)],
        }),
        { more: ctx.url('expenses.index'), empty: 'Onay bekleyen masraf talebi yok.' }
      )
    )
  }
  if (await ctx.can('hr.employee-document.read')) {
    const limit = localDate(new Date(Date.now() + DOCUMENT_DAYS * DAY))
    const due = (await ctx.queries.ask(ListEmployeeDocuments, {}))
      .filter((d) => d.validUntil && d.validUntil <= limit)
      .sort((a, b) => a.validUntil!.localeCompare(b.validUntil!))
    const expired = due.some((d) => d.validUntil! < today)
    tiles.push({ title: 'Süresi dolan belgeler', value: String(due.length), icon: 'ti ti-file-alert', href: '#documents', alert: expired })
    lists.push(
      workspaceList(
        'documents',
        'Süresi dolan belgeler',
        ['Belge', 'Personel', 'Belge no', 'Geçerlilik'],
        due,
        (d) => ({
          href: ctx.url('employee-documents.show', { id: d.id }),
          cells: [d.number, names.get(d.employeeId) ?? '', d.documentNo, d.validUntil! < today ? { text: `${dmy(d.validUntil)} doldu`, badge: 'danger' } : dmy(d.validUntil)],
        }),
        { more: ctx.url('document-gaps.index'), empty: `${DOCUMENT_DAYS} gün içinde süresi dolacak belge yok.` }
      )
    )
  }
  // atlas:tiles
  return respond.view('hr::workspace', {
    workspace: {
      title: 'İnsan kaynakları',
      groups: [
        {
          caption: 'Kayıt',
          items: [
            ...((await ctx.can('hr.employee.create')) ? [{ text: 'Yeni personel', icon: 'ti ti-plus', variant: 'primary', href: ctx.url('employees.new') }] : []),
            ...((await ctx.can('hr.leave-request.create')) ? [{ text: 'Yeni izin talebi', icon: 'ti ti-calendar-event', href: ctx.url('leave-requests.new') }] : []),
          ],
        },
      ],
      tiles,
      lists,
      charts: (await ctx.can('hr.employee.report')) ? ctx.url('employees.report-headcount') : [],
      links: [
        { title: 'Kayıtlar', links },
        { title: 'Kurulum', links: setup },
      ].filter((g) => g.links.length),
    },
  })
}
