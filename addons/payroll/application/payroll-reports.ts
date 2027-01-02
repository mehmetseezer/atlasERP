/** Bordro raporları ve yasal hazırlık listeleri: hepsi aynı tablo biçimindedir, ekran ve CSV aynı veriyi gösterir. */
import { NotFoundError, ratio, type Money, __, sourceText, dateText } from '@atlas/kernel'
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
const dmy = (date: string | null) => (date ? dateText(date) : '')
const isMoney = (c: Cell): c is Money => typeof c !== 'string'
const statusLabel = (s: SlipRow) => ContractSgkStatusOptions.find((o) => o.value === s.sgk_status)?.label ?? ''
const who = (s: SlipRow): Cell[] => [s.employee_no, s.employee_name]

/** Ayın onaylı çıkış hesapları: izin ücretinin primi ve ödemelerin vergisi aynı ayın bildirimine girer. */
interface Source {
  readonly period: PeriodRow
  readonly slips: readonly SlipRow[]
  readonly exits: readonly TerminationRow[]
}
const exitText = sourceText('Onaylı çıkış hesaplarının izin ücreti primi ve vergileri personelin satırına eklendi.')
const withExit = (x: Source, s: SlipRow, slipValue: string, key: 'sgk_base' | 'tax_base' | 'income_tax' | 'stamp_tax') =>
  sum([tl(slipValue), ...x.exits.filter((e) => e.employee_id === s.employee_id).map((e) => tl(e[key]))])

const TABLES: Record<Exclude<PayrollReportKind, 'kidem' | 'yillik' | 'odeme' | 'kesinti' | 'fark'>, (x: Source) => Table> = {
  icmal: ({ slips }) => ({
    columns: [__('No'), __('Personel'), __('Departman'), __('Gün'), __('Brüt'), __('SGK işçi'), __('İşsizlik işçi'), __('Vergi matrahı'), __('Gelir vergisi'), __('GV istisnası'), __('Damga vergisi'), __('DV istisnası'), __('Net'), __('Kesintiler'), __('Ödenecek'), __('İşveren maliyeti')],
    rows: slips.map((s) => [...who(s), s.department, String(s.days), ...[s.gross, s.sgk_employee, s.unemployment_employee, s.gv_base, s.gv, s.gv_exemption, s.dv, s.dv_exemption, s.net, s.deductions, s.payable, s.employer_cost].map(tl)]),
  }),
  maliyet: ({ slips }) => {
    const keys: ReadonlyArray<readonly [CostKey, string]> = [['gross', __('Brüt')], ['sgkEmployer', __('SGK işveren')], ['unemploymentEmployer', __('İşsizlik işveren')], ['incentive', __('Teşvik')], ['employerCost', __('İşveren maliyeti')]]
    return { columns: [__('Masraf merkezi'), __('Personel'), ...keys.map(([, label]) => label)], rows: costCenters(slips).map((c) => [c.costCenter || __('Tanımsız'), String(c.employees), ...keys.map(([key]) => tl(c[key]))]) }
  },
  aphb: (x) => ({
    columns: [__('İşyeri sicil no'), __('SGK sicil no'), __('Personel'), __('Sigortalılık'), __('Belge türü'), __('Kanun no'), __('Gün'), __('Prime esas kazanç'), __('Eksik gün'), __('Eksik gün nedeni'), __('İşe giriş'), __('İşten çıkış')],
    rows: [...x.slips]
      .sort((a, b) => (a.sgk_workplace + a.incentive_law + a.employee_no < b.sgk_workplace + b.incentive_law + b.employee_no ? -1 : 1))
      .map((s) => [s.sgk_workplace, s.sgk_no, s.employee_name, statusLabel(s), s.incentive_document, s.incentive_law, String(s.days), withExit(x, s, s.sgk_base, 'sgk_base'), String(s.missing_days), s.missing_day_code ?? '', dmy(s.started_on), dmy(s.ended_on)]),
    notes: [sourceText('Belge türü teşvik kaydından gelir; teşviksiz personelde e-Bildirge girişinde seçilir.'), ...(x.exits.length ? [__(exitText)] : [])],
  }),
  muhsgk: (x) => ({
    columns: [__('No'), __('Personel'), __('Brüt'), __('Önceki matrah'), __('Ayın matrahı'), __('Hesaplanan gelir vergisi'), __('Asgari ücret istisnası'), __('Kesilen gelir vergisi'), __('Damga vergisi'), __('Damga istisnası'), __('Kesilen damga vergisi')],
    rows: x.slips.map((s) => {
      const tax = withExit(x, s, s.gv, 'income_tax')
      const stamp = withExit(x, s, s.dv, 'stamp_tax')
      return [...who(s), tl(s.gross), tl(s.gv_prior), withExit(x, s, s.gv_base, 'tax_base'), tax, tl(s.gv_exemption), tax.subtract(tl(s.gv_exemption)), stamp, tl(s.dv_exemption), stamp.subtract(tl(s.dv_exemption))]
    }),
    notes: x.exits.length ? [__(exitText)] : [],
  }),
  tesvik: ({ slips }) => ({
    columns: [__('No'), __('Personel'), __('Teşvik'), __('Kanun no'), __('Belge türü'), __('Gün'), __('Prime esas kazanç'), __('İşveren payı'), __('Teşvik tutarı')],
    rows: slips.filter((s) => s.incentive_code).map((s) => [...who(s), s.incentive_code, s.incentive_law, s.incentive_document, String(s.days), tl(s.sgk_base), tl(s.sgk_employer), tl(s.incentive_amount)]),
  }),
}

async function payments(deps: PayrollDeps, slips: readonly SlipRow[]): Promise<Table> {
  const rows: Cell[][] = []
  for (const s of slips) if (!tl(s.payable).isZero()) rows.push([...who(s), (await deps.s.maskedIban(s.employee_id)) || __('IBAN yok'), tl(s.payable)])
  return { columns: [__('No'), __('Personel'), 'IBAN', __('Ödenecek')], rows }
}

/** Kimin adına, kime, ne kadar kesildi: icra dairesine ve emeklilik şirketine yapılacak ödemenin dökümü */
async function deductions({ t }: PayrollDeps, slips: readonly SlipRow[]): Promise<Table> {
  const files = new Map((await t.garnishments.find()).map((g) => [g.id, g]))
  const provider = (await t.settings.findOne({}))?.pension_provider ?? ''
  const rows: Cell[][] = []
  for (const s of slips)
    for (const l of await t.slipLines.find({ slip_id: s.id, kind: 'deduction' }, { orderBy: [['sequence', 'asc']] })) {
      const file = files.get(l.source_id ?? '')
      rows.push([...who(s), l.name, file?.office ?? (l.code === 'BES' ? provider : ''), file?.file_no ?? '', tl(l.amount)])
    }
  return { columns: [__('No'), __('Personel'), __('Kesinti'), __('Ödenecek yer'), __('Dosya no'), __('Tutar')], rows: rows.sort((a, b) => (`${String(a[2])}` < `${String(b[2])}` ? -1 : 1)) }
}

async function yearly(deps: PayrollDeps, month: string): Promise<Table> {
  const year = month.slice(0, 4)
  const slips = await deps.t.slips.select({ where: { month: { from: `${year}-01`, before: `${year}-13` } }, orderBy: [['month', 'asc']] })
  const people = new Map<string, SlipRow[]>()
  for (const s of slips) people.set(s.employee_id, [...(people.get(s.employee_id) ?? []), s])
  const total = (rows: readonly SlipRow[], key: 'gross' | 'gv_base' | 'gv' | 'gv_exemption' | 'dv' | 'net' | 'employer_cost') => sum(rows.map((r) => tl(r[key])))
  return {
    columns: [__('No'), __('Personel'), __('Ay'), __('Gün'), __('Brüt'), __('Vergi matrahı'), __('Gelir vergisi'), __('GV istisnası'), __('Damga vergisi'), __('Net'), __('İşveren maliyeti')],
    rows: [...people.values()].map((rows) => [...who(rows.at(-1)!), String(rows.length), String(rows.reduce((n, r) => n + r.days, 0)), ...(['gross', 'gv_base', 'gv', 'gv_exemption', 'dv', 'net', 'employer_cost'] as const).map((key) => total(rows, key))]),
    notes: [sourceText('Hesaplanmış bütün aylar sayılır; çıkış hesapları ve devreden matrah dahil değildir.')],
  }
}

/** Ay sonunda ayrılsalar ödenecek kıdem ve ihbar: çıplak ücretle, kıdem bir yılını dolduranlara */
async function severance(deps: PayrollDeps, ctx: Ctx, period: PeriodRow): Promise<Table> {
  const { legal, date, people, skipped } = await severanceBasis(deps, ctx, period.month, ['ihbar_sureleri'])
  const steps = legal.brackets('ihbar_sureleri')
  return {
    columns: [__('No'), __('Personel'), __('İşe giriş'), __('Kıdem'), __('Aylık brüt'), __('Kıdem yükü'), __('İhbar haftası'), __('İhbar yükü')],
    rows: people.map(({ person: p, hiredOn, seniority: s, wage, liability }) => {
      const weeks = noticeWeeks(hiredOn, date, steps)
      return [p.number, p.name, dmy(hiredOn), __('{years} yıl {days} gün', { years: s.years, days: s.days }), wage, liability, String(weeks), wage.multiply(ratio(weeks * 7, MONTH_DAYS))]
    }),
    notes: [sourceText('Yan haklar dahil değildir; bir yılını doldurmayan personelde kıdem yükü sıfırdır.'), ...(skipped.length ? [sourceText('Brüt ücreti bulunamadığı için hesaplanmayanlar: {skipped}.', { skipped: skipped.join(', ') })] : [])],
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
    columns: [__('Fark bordrosu'), __('Ait olduğu ay'), __('İşyeri sicil no'), __('SGK sicil no'), __('Personel'), __('Sigortalılık'), __('Fark (brüt)'), __('Ek prime esas kazanç'), __('SGK işçi'), __('İşsizlik işçi'), __('SGK işveren'), __('İşsizlik işveren')],
    rows,
    notes: [sourceText('Ek belge her ay için ayrı verilir; gün sayısı sıfır yazılır. Ek belgede teşvik uygulanmaz.'), sourceText('Gelir ve damga vergisi farkın ödendiği dönemin MUHSGK listesindedir.')],
  }
}

export const payrollReportHandler = (deps: PayrollDeps): QueryHandlerRegistration<{ kind: PayrollReportKind; periodId: string }, PayrollReportDto> => ({
  query: GetPayrollReport,
  access: { permission: 'payroll.report.read' },
  validate(input) {
    const r = new InputReader(input)
    const kind = r.text('kind', { required: true }) as PayrollReportKind
    if (!PayrollReportOptions.some((o) => o.value === kind)) r.issues.push({ path: 'kind', message: __('geçersiz') })
    const periodId = r.text('periodId', { required: true, pattern: ID }) ?? ''
    r.done()
    return { kind, periodId }
  },
  async handle({ kind, periodId }, ctx) {
    const period = await deps.t.periods.findOne({ id: periodId })
    if (!period) throw new NotFoundError(__('Bordro dönemi bulunamadı.'))
    const slips = await deps.t.slips.find({ period_id: period.id }, { orderBy: [['employee_no', 'asc']] })
    const exits = await deps.t.terminations.select({ where: { status: 'approved', last_day: { from: period.month, before: `${period.month}~` } } })
    const table =
      kind === 'odeme' ? await payments(deps, slips) : kind === 'kesinti' ? await deductions(deps, slips) : kind === 'yillik' ? await yearly(deps, period.month) : kind === 'kidem' ? await severance(deps, ctx, period) : kind === 'fark' ? await retro(deps, period) : TABLES[kind]({ period, slips, exits })
    const amounts = table.columns.map((_, i) => table.rows.length > 0 && table.rows.every((r) => isMoney(r[i]!)))
    return {
      kind,
      title: PayrollReportOptions.find((o) => o.value === kind)!.label,
      subtitle: kind === 'yillik' ? period.month.slice(0, 4) : `${period.month} · ${period.number}`,
      columns: table.columns.map((label, i) => ({ label, isAmount: amounts[i]! })),
      rows: table.rows.map((r) => r.map((c) => (isMoney(c) ? c.toDecimalString() : c))),
      totals: table.columns.map((_, i) => (amounts[i] ? sum(table.rows.map((r) => r[i] as Money)).toDecimalString() : '')),
      notes: [...(table.notes ?? []), ...(period.status === 'posted' || kind === 'kidem' ? [] : [sourceText('Dönem kesinleşmedi; tutarlar değişebilir.')])],
    }
  },
})
