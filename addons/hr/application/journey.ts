/**
 * İşe giriş ve çıkış kontrol listesi ile çıkış planı (ADR-0083). Liste saklanmaz: her adım işin yapıldığı kayıttan
 * okunur, başka modüllerin adımları `hr.employment-steps` noktasından gelir.
 */
import { NotFoundError, __, dateText } from '@atlas/kernel'
import { ID, InputReader, localDate, type QueryHandlerRegistration } from '@atlas/sdk'
import { EmploymentSteps, GetEmploymentJourney, GetExitPlan, type EmploymentJourneyDto, type EmploymentStepDto, type ExitPlanDto } from '../contracts/index.ts'
import { addDays, addMonths, isDate } from '../domain/leave.ts'
import { DEFAULT_NOTICE_RULES, noticeWeeks, seniorityOf, type NoticeRules } from '../domain/sgk.ts'
import { balanceOf, holdsDates } from './leave.ts'
import { managerOf } from './people.ts'
import type { EmployeeRow, EmploymentRow, StaffTables } from './rows.ts'
import { sgkFilings } from './sgk-filings.ts'
import { documentGaps } from './staff-queries.ts'

export const NOTICE_RULES_PARAMETER = 'hr.notice.rules'
/** İşe giriş listesi bu kadar gün açık kalır; eski personelin sayfasında görünmez. */
const ENTRY_DAYS = 60
const EXIT_DAYS = 90

/** Sistem hesapları base modülünden okunur; kullanıcı listesini göremeyen için undefined. */
export interface AccountSource {
  activeUserIds(): Promise<ReadonlySet<string> | undefined>
}

type Phase = EmploymentJourneyDto['phase']
export function phaseOf(row: EmploymentRow, today: string): Phase {
  if (row.status === 'ended') return row.end_date && addDays(row.end_date, EXIT_DAYS) >= today ? 'exit' : 'none'
  if (row.status === 'active' && row.end_date) return 'exit'
  return row.status === 'draft' || addDays(row.start_date, ENTRY_DAYS) >= today ? 'entry' : 'none'
}

const list = (names: readonly string[], limit = 4): string => [names.slice(0, limit).join(', '), names.length > limit ? __('ve {count} tane daha', { count: names.length - limit }) : ''].filter(Boolean).join(' ')
const step = (key: string, state: EmploymentStepDto['state'], title: string, detail = '', href = '', action = ''): EmploymentStepDto => ({ key, state, title, detail, href, action })

async function sgkStep(t: StaffTables, kind: 'entry' | 'exit', row: EmploymentRow, today: string): Promise<EmploymentStepDto[]> {
  const filing = (await sgkFilings(t, today))?.find((f) => f.kind === kind && f.sourceId === row.id)
  if (!filing) return []
  const title = kind === 'entry' ? __('SGK işe giriş bildirgesi') : __('SGK işten ayrılış bildirgesi')
  if (filing.state === 'filed') return [step(`sgk_${kind}`, 'done', title)]
  const due = __('Son gün {date}.', { date: dateText(filing.dueDate) })
  const detail = filing.changed ? `${due} ${__('Bildirildikten sonra tarih değişti; SGK\'da düzeltilmeli.')}` : due
  return [step(`sgk_${kind}`, filing.state === 'late' ? 'late' : filing.state === 'due' ? 'todo' : 'info', title, detail, '/hr/sgk-filings', __('Bildirimleri aç'))]
}

async function entrySteps(t: StaffTables, row: EmploymentRow, employee: EmployeeRow, today: string): Promise<EmploymentStepDto[]> {
  const card = `/hr/employees/${employee.id}`
  const [identity, gaps, manager, sgk] = await Promise.all([
    t.employeeIdentities.findOne({ employee_id: employee.id }),
    documentGaps(t, [{ ...employee, position_id: row.position_id }], today),
    row.manager_id ? t.employees.findOne({ id: row.manager_id }) : managerOf(t, { ...employee, department_id: row.department_id }),
    sgkStep(t, 'entry', row, today),
  ])
  const missing = [...(identity?.national_id ? [] : [__('TCKN')]), ...(identity?.iban ? [] : [__('IBAN')])]
  return [
    missing.length ? step('identity', 'todo', __('Kimlik ve banka bilgisini girin'), __('Eksik: {fields}', { fields: missing.join(', ') }), card, __('Personel kartını aç')) : step('identity', 'done', __('Kimlik ve banka bilgisi')),
    ...sgk,
    gaps.length ? step('documents', 'todo', __('Özlük belgelerini tamamlayın'), list(gaps.map((g) => g.typeName)), `/hr/employee-documents/new?employeeId=${employee.id}&typeId=${gaps[0]!.typeId}`, __('Belge ekle')) : step('documents', 'done', __('Özlük belgeleri')),
    manager ? step('manager', 'done', __('Yönetici: {name}', { name: manager.name })) : step('manager', 'info', __('Yönetici seçilmemiş'), __('İzin ve masraf taleplerini insan kaynakları onaylar.')),
    employee.user_id ? step('account', 'done', __('Sistem hesabı')) : step('account', 'info', __('Sistem hesabı bağlı değil'), __('Bağlanırsa kişi iznini ve masrafını kendisi girer.'), card, __('Personel kartını aç')),
    ...(row.status === 'draft'
      ? [row.start_date > today ? step('start', 'info', __('İşe başlatma'), __('{date} günü "İşe başlat" düğmesiyle yapılır.', { date: dateText(row.start_date) })) : step('start', 'todo', __('İşe başlatın'), __('İşe giriş günü geldi; izin, vardiya ve bordro bundan sonra açılır.'))]
      : [step('start', 'done', __('İşe başlatıldı'))]),
  ]
}

async function exitSteps(t: StaffTables, row: EmploymentRow, employee: EmployeeRow, today: string, accounts: AccountSource): Promise<EmploymentStepDto[]> {
  const own = { employee_id: employee.id }
  const [assets, expenses, leaves, active, sgk] = await Promise.all([
    t.assetIssues.find({ ...own, status: 'issued' }),
    t.expenses.select({ where: { ...own, status: { in: ['submitted', 'pending_approval', 'approved'] } } }),
    t.leaveRequests.find(own),
    accounts.activeUserIds(),
    sgkStep(t, 'exit', row, today),
  ])
  const ended = row.status === 'ended'
  const open = leaves.filter((r) => holdsDates(r) && (r.status !== 'approved' || r.end_date > row.end_date!))
  const account = employee.user_id ? active?.has(employee.user_id) : false
  return [
    ...(row.termination_code_id ? [step('reason', 'done', __('Çıkış nedeni'))] : [step('reason', 'todo', __('Çıkış nedenini seçin'), __('SGK çıkış kodu olmadan çıkış tamamlanmaz.'), `/hr/employments/${row.id}/exit`, __('Çıkış planını aç'))]),
    assets.length ? step('assets', ended ? 'late' : 'todo', __('Zimmetleri geri alın'), list(assets.map((a) => a.item)), `/hr/asset-issues/${assets[0]!.id}`, __('Zimmeti aç')) : step('assets', 'done', __('Zimmet iadesi')),
    open.length ? step('leaves', 'todo', __('Açık izin taleplerini sonuçlandırın'), list(open.map((r) => r.number)), `/hr/leave-requests/${open[0]!.id}`, __('Talebi aç')) : step('leaves', 'done', __('Açık izin talebi yok')),
    expenses.length ? step('expenses', 'todo', __('Masraf taleplerini kapatın'), list(expenses.map((x) => x.number)), `/hr/expenses/${expenses[0]!.id}`, __('Talebi aç')) : step('expenses', 'done', __('Açık masraf talebi yok')),
    ended
      ? step('terminate', 'done', __('Çıkış tamamlandı'))
      : row.end_date! > today
        ? step('terminate', 'info', __('Çıkışın tamamlanması'), __('{date} günü "İşten çıkar" düğmesiyle yapılır.', { date: dateText(row.end_date!) }))
        : step('terminate', row.end_date! < today ? 'late' : 'todo', __('Çıkışı tamamlayın'), __('Son çalışma günü geldi; "İşten çıkar" düğmesine basın.')),
    ...sgk,
    ...(active
      ? [account ? step('account', ended ? 'late' : 'info', __('Sistem hesabını kapatın'), ended ? __('Ayrılan kişi sisteme hâlâ girebiliyor.') : __('Son çalışma gününden sonra kapatılır.'), `/base/users/${employee.user_id}`, __('Kullanıcıyı aç')) : step('account', 'done', __('Açık sistem hesabı yok'))]
      : []),
    step('certificate', 'info', __('Çalışma belgesini verin'), __('İşten ayrılan herkese verilmesi zorunludur.'), `/hr/employments/${row.id}/certificate`, __('Belgeyi aç')),
  ]
}

const ORDER = ['late', 'todo', 'info', 'done']

export function journeyQueryHandlers(t: StaffTables, accounts: AccountSource) {
  const one = async (id: string): Promise<{ row: EmploymentRow; employee: EmployeeRow }> => {
    const row = await t.employments.findOne({ id })
    const employee = row && (await t.employees.findOne({ id: row.employee_id }))
    if (!employee) throw new NotFoundError(__('İstihdam dönemi bulunamadı.'))
    return { row, employee }
  }
  const journey: QueryHandlerRegistration<{ id: string }, EmploymentJourneyDto> = {
    query: GetEmploymentJourney,
    access: { permission: 'hr.employment.read' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      const { row, employee } = await one(id)
      const today = localDate(ctx.now())
      const phase = phaseOf(row, today)
      if (phase === 'none') return { phase, steps: [] }
      const own = phase === 'entry' ? await entrySteps(t, row, employee, today) : await exitSteps(t, row, employee, today, accounts)
      const others = await ctx.extensions.collect(EmploymentSteps, { employeeId: employee.id, employmentId: row.id, phase, startDate: row.start_date, endDate: row.end_date, ended: row.status === 'ended' })
      return { phase, steps: [...own, ...others.flat()].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state)) }
    },
  }
  const plan: QueryHandlerRegistration<{ id: string; noticeOn?: string; endDate?: string }, ExitPlanDto> = {
    query: GetExitPlan,
    access: { permission: 'hr.employment.read' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const noticeOn = r.text('noticeOn', { max: 10 }) || undefined
      const endDate = r.text('endDate', { max: 10 }) || undefined
      for (const [path, value] of Object.entries({ noticeOn, endDate })) if (value && !isDate(value)) r.issues.push({ path, message: __('geçerli bir tarih değil') })
      r.done()
      return { id, ...(noticeOn ? { noticeOn } : {}), ...(endDate ? { endDate } : {}) }
    },
    async handle(input, ctx) {
      const { row, employee } = await one(input.id)
      const today = localDate(ctx.now())
      const notice = input.noticeOn ?? row.notice_on ?? (today < row.start_date ? row.start_date : today)
      const last = input.endDate ?? row.end_date ?? notice
      const rules = (await ctx.parameters.get<NoticeRules>(NOTICE_RULES_PARAMETER, notice)) ?? DEFAULT_NOTICE_RULES
      const weeks = noticeWeeks(rules, row.start_date, notice)
      return {
        employeeName: employee.name,
        seniority: seniorityOf(row.start_date, last < row.start_date ? row.start_date : last),
        noticeWeeks: weeks,
        noticeLastDay: addDays(notice, weeks * 7),
        inProbation: !!row.probation_end && notice <= row.probation_end,
        fixedTerm: row.contract_type === 'fixed',
        balance: await balanceOf(t, employee.id),
        releaseFrom: addMonths(last, 1),
      }
    },
  }
  return [journey, plan]
}

