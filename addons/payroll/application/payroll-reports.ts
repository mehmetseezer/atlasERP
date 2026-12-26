/** Bordro raporları ve yasal hazırlık listeleri: hepsi aynı tablo biçimindedir, ekran ve CSV aynı veriyi gösterir. */
import { NotFoundError, ratio, type Money } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ContractSgkStatusOptions, GetPayrollReport, PayrollReportOptions, type PayrollReportDto, type PayrollReportKind } from '../contracts/index.ts'
import { sum, tl } from '../domain/legal.ts'
import { MONTH_DAYS } from '../domain/slip.ts'
import { noticeWeeks } from '../domain/termination.ts'
import type { Ctx, PayrollDeps } from './deps.ts'
import { costCenters, type CostKey } from './payroll-run.ts'
import type { PeriodRow } from './period.ts'
import { severanceBasis } from './severance-provision.ts'
import type { SlipRow } from './slip.ts'
import type { TerminationRow } from './termination.ts'

type Cell = string | Money
interface Table {
  readonly columns: readonly string[]
  readonly rows: ReadonlyArray<readonly Cell[]>
  readonly notes?: readonly string[]
}
const dmy = (date: string | null) => (date ? date.split('-').reverse().join('.') : '')
const isMoney = (c: Cell): c is Money => typeof c !== 'string'
const statusLabel = (s: SlipRow) => ContractSgkStatusOptions.find((o) => o.value === s.sgk_status)?.label ?? ''
const who = (s: SlipRow): Cell[] => [s.employee_no, s.employee_name]

/** Ayın onaylı çıkış hesapları: izin ücretinin primi ve ödemelerin vergisi aynı ayın bildirimine girer. */
interface Source {
  readonly period: PeriodRow
  readonly slips: readonly SlipRow[]
  readonly exits: readonly TerminationRow[]
}
const exitText = 'Onaylı çıkış hesaplarının izin ücreti primi ve vergileri personelin satırına eklendi.'
const withExit = (x: Source, s: SlipRow, slipValue: string, key: 'sgk_base' | 'tax_base' | 'income_tax' | 'stamp_tax') =>
  sum([tl(slipValue), ...x.exits.filter((e) => e.employee_id === s.employee_id).map((e) => tl(e[key]))])

const TABLES: Record<Exclude<PayrollReportKind, 'kidem' | 'yillik' | 'odeme' | 'fark'>, (x: Source) => Table> = {
  icmal: ({ slips }) => ({
    columns: ['No', 'Personel', 'Departman', 'Gün', 'Brüt', 'SGK işçi', 'İşsizlik işçi', 'Vergi matrahı', 'Gelir vergisi', 'GV istisnası', 'Damga vergisi', 'DV istisnası', 'Net', 'Kesintiler', 'Ödenecek', 'İşveren maliyeti'],
    rows: slips.map((s) => [...who(s), s.department, String(s.days), ...[s.gross, s.sgk_employee, s.unemployment_employee, s.gv_base, s.gv, s.gv_exemption, s.dv, s.dv_exemption, s.net, s.deductions, s.payable, s.employer_cost].map(tl)]),
  }),
  maliyet: ({ slips }) => {
    const keys: ReadonlyArray<readonly [CostKey, string]> = [['gross', 'Brüt'], ['sgkEmployer', 'SGK işveren'], ['unemploymentEmployer', 'İşsizlik işveren'], ['incentive', 'Teşvik'], ['employerCost', 'İşveren maliyeti']]
    return { columns: ['Masraf merkezi', 'Personel', ...keys.map(([, label]) => label)], rows: costCenters(slips).map((c) => [c.costCenter || 'Tanımsız', String(c.employees), ...keys.map(([key]) => tl(c[key]))]) }
  },
  aphb: (x) => ({
    columns: ['İşyeri sicil no', 'SGK sicil no', 'Personel', 'Sigortalılık', 'Belge türü', 'Kanun no', 'Gün', 'Prime esas kazanç', 'Eksik gün', 'Eksik gün nedeni', 'İşe giriş', 'İşten çıkış'],
    rows: [...x.slips]
      .sort((a, b) => (a.sgk_workplace + a.incentive_law + a.employee_no < b.sgk_workplace + b.incentive_law + b.employee_no ? -1 : 1))
      .map((s) => [s.sgk_workplace, s.sgk_no, s.employee_name, statusLabel(s), s.incentive_document, s.incentive_law, String(s.days), withExit(x, s, s.sgk_base, 'sgk_base'), String(s.missing_days), s.missing_day_code ?? '', dmy(s.started_on), dmy(s.ended_on)]),
    notes: ['Belge türü teşvik kaydından gelir; teşviksiz personelde e-Bildirge girişinde seçilir.', ...(x.exits.length ? [exitText] : [])],
  }),
  muhsgk: (x) => ({
    columns: ['No', 'Personel', 'Brüt', 'Önceki matrah', 'Ayın matrahı', 'Hesaplanan gelir vergisi', 'Asgari ücret istisnası', 'Kesilen gelir vergisi', 'Damga vergisi', 'Damga istisnası', 'Kesilen damga vergisi'],
    rows: x.slips.map((s) => {
      const tax = withExit(x, s, s.gv, 'income_tax')
      const stamp = withExit(x, s, s.dv, 'stamp_tax')
      return [...who(s), tl(s.gross), tl(s.gv_prior), withExit(x, s, s.gv_base, 'tax_base'), tax, tl(s.gv_exemption), tax.subtract(tl(s.gv_exemption)), stamp, tl(s.dv_exemption), stamp.subtract(tl(s.dv_exemption))]
    }),
    notes: x.exits.length ? [exitText] : [],
  }),
  tesvik: ({ slips }) => ({
    columns: ['No', 'Personel', 'Teşvik', 'Kanun no', 'Belge türü', 'Gün', 'Prime esas kazanç', 'İşveren payı', 'Teşvik tutarı'],
    rows: slips.filter((s) => s.incentive_code).map((s) => [...who(s), s.incentive_code, s.incentive_law, s.incentive_document, String(s.days), tl(s.sgk_base), tl(s.sgk_employer), tl(s.incentive_amount)]),
  }),
}

async function payments(deps: PayrollDeps, slips: readonly SlipRow[]): Promise<Table> {
  const rows: Cell[][] = []
  for (const s of slips) if (!tl(s.payable).isZero()) rows.push([...who(s), (await deps.s.maskedIban(s.employee_id)) || 'IBAN yok', tl(s.payable)])
  return { columns: ['No', 'Personel', 'IBAN', 'Ödenecek'], rows }
}

async function yearly(deps: PayrollDeps, month: string): Promise<Table> {
  const year = month.slice(0, 4)
  const slips = await deps.t.slips.select({ where: { month: { from: `${year}-01`, before: `${year}-13` } }, orderBy: [['month', 'asc']] })
  const people = new Map<string, SlipRow[]>()
  for (const s of slips) people.set(s.employee_id, [...(people.get(s.employee_id) ?? []), s])
  const total = (rows: readonly SlipRow[], key: 'gross' | 'gv_base' | 'gv' | 'gv_exemption' | 'dv' | 'net' | 'employer_cost') => sum(rows.map((r) => tl(r[key])))
  return {
    columns: ['No', 'Personel', 'Ay', 'Gün', 'Brüt', 'Vergi matrahı', 'Gelir vergisi', 'GV istisnası', 'Damga vergisi', 'Net', 'İşveren maliyeti'],
    rows: [...people.values()].map((rows) => [...who(rows.at(-1)!), String(rows.length), String(rows.reduce((n, r) => n + r.days, 0)), ...(['gross', 'gv_base', 'gv', 'gv_exemption', 'dv', 'net', 'employer_cost'] as const).map((key) => total(rows, key))]),
    notes: ['Hesaplanmış bütün aylar sayılır; çıkış hesapları ve devreden matrah dahil değildir.'],
  }
}

/** Ay sonunda ayrılsalar ödenecek kıdem ve ihbar: çıplak ücretle, kıdem bir yılını dolduranlara */
async function severance(deps: PayrollDeps, ctx: Ctx, period: PeriodRow): Promise<Table> {
  const { legal, date, people, skipped } = await severanceBasis(deps, ctx, period.month, ['ihbar_sureleri'])
  const steps = legal.brackets('ihbar_sureleri')
  return {
    columns: ['No', 'Personel', 'İşe giriş', 'Kıdem', 'Aylık brüt', 'Kıdem yükü', 'İhbar haftası', 'İhbar yükü'],
    rows: people.map(({ person: p, hiredOn, seniority: s, wage, liability }) => {
      const weeks = noticeWeeks(hiredOn, date, steps)
      return [p.number, p.name, dmy(hiredOn), `${s.years} yıl ${s.days} gün`, wage, liability, String(weeks), wage.multiply(ratio(weeks * 7, MONTH_DAYS))]
    }),
    notes: ['Yan haklar dahil değildir; bir yılını doldurmayan personelde kıdem yükü sıfırdır.', ...(skipped.length ? [`Brüt ücreti bulunamadığı için hesaplanmayanlar: ${skipped.join(', ')}.`] : [])],
  }
}

/** Dönemde ödenen fark bordrolarının ek prim bildirimi: fark, ait olduğu ayın kazancına eklenir. */
async function retro(deps: PayrollDeps, period: PeriodRow): Promise<Table> {
  const runs = await deps.t.retroRuns.find({ period_id: period.id }, { orderBy: [['number', 'asc']] })
  const rows: Cell[][] = []
  for (const run of runs) {
    const people = new Map((await deps.t.retroPeople.find({ run_id: run.id })).map((p) => [p.employee_id, p]))
    for (const l of await deps.t.retroLines.find({ run_id: run.id }, { orderBy: [['month', 'asc']] })) {
      if (tl(l.gross).isZero()) continue
      const slip = await deps.t.slips.findOne({ employee_id: l.employee_id, month: l.month })
      const amounts = [l.gross, l.sgk_base, l.sgk_employee, l.unemployment_employee, l.sgk_employer, l.unemployment_employer].map(tl)
      rows.push([run.number, l.month, slip?.sgk_workplace ?? '', slip?.sgk_no ?? '', people.get(l.employee_id)?.employee_name ?? '', slip ? statusLabel(slip) : '', ...amounts])
    }
  }
  return {
    columns: ['Fark bordrosu', 'Ait olduğu ay', 'İşyeri sicil no', 'SGK sicil no', 'Personel', 'Sigortalılık', 'Fark (brüt)', 'Ek prime esas kazanç', 'SGK işçi', 'İşsizlik işçi', 'SGK işveren', 'İşsizlik işveren'],
    rows,
    notes: ['Ek belge her ay için ayrı verilir; gün sayısı sıfır yazılır. Ek belgede teşvik uygulanmaz.', 'Gelir ve damga vergisi farkın ödendiği dönemin MUHSGK listesindedir.'],
  }
}

export const payrollReportHandler = (deps: PayrollDeps): QueryHandlerRegistration<{ kind: PayrollReportKind; periodId: string }, PayrollReportDto> => ({
  query: GetPayrollReport,
  access: { permission: 'payroll.report.read' },
  validate(input) {
    const r = new InputReader(input)
    const kind = r.text('kind', { required: true }) as PayrollReportKind
    if (!PayrollReportOptions.some((o) => o.value === kind)) r.issues.push({ path: 'kind', message: 'geçersiz' })
    const periodId = r.text('periodId', { required: true, pattern: ID }) ?? ''
    r.done()
    return { kind, periodId }
  },
  async handle({ kind, periodId }, ctx) {
    const period = await deps.t.periods.findOne({ id: periodId })
    if (!period) throw new NotFoundError('Bordro dönemi bulunamadı.')
    const slips = await deps.t.slips.find({ period_id: period.id }, { orderBy: [['employee_no', 'asc']] })
    const exits = await deps.t.terminations.select({ where: { status: 'approved', last_day: { from: period.month, before: `${period.month}~` } } })
    const table =
      kind === 'odeme' ? await payments(deps, slips) : kind === 'yillik' ? await yearly(deps, period.month) : kind === 'kidem' ? await severance(deps, ctx, period) : kind === 'fark' ? await retro(deps, period) : TABLES[kind]({ period, slips, exits })
    const amounts = table.columns.map((_, i) => table.rows.length > 0 && table.rows.every((r) => isMoney(r[i]!)))
    return {
      kind,
      title: PayrollReportOptions.find((o) => o.value === kind)!.label,
      subtitle: kind === 'yillik' ? period.month.slice(0, 4) : `${period.month} · ${period.number}`,
      columns: table.columns.map((label, i) => ({ label, isAmount: amounts[i]! })),
      rows: table.rows.map((r) => r.map((c) => (isMoney(c) ? c.toDecimalString() : c))),
      totals: table.columns.map((_, i) => (amounts[i] ? sum(table.rows.map((r) => r[i] as Money)).toDecimalString() : '')),
      notes: [...(table.notes ?? []), ...(period.status === 'posted' || kind === 'kidem' ? [] : ['Dönem kesinleşmedi; tutarlar değişebilir.'])],
    }
  },
})
