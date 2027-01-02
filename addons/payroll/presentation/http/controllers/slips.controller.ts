/** Bordro · Dönemin satırları ve pusula çıktıları; puantajı yenileme düğmesi. */
import { Money, __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { CheckPeriod, ContractSgkStatusOptions, FillTimesheets, GetPayrollLetterhead, GetPeriod, GetSlip, ListSlips, type PeriodDto, type SlipDetailDto } from '../../../contracts/index.ts'
import { dmy, formFailure, qty, trMoney } from '../form-errors.ts'

/** Dönem sayfasının satır ve denetim bölümü */
export async function periodDetail(ctx: HttpRequestContext, period: PeriodDto) {
  const [canFill, canReport, canSend, canEnter, slips] = await Promise.all([ctx.can('payroll.timesheet.update'), ctx.can('payroll.report.read'), ctx.can('payroll.slip.send'), ctx.can('payroll.timesheet.read'), ctx.queries.ask(ListSlips, { periodId: period.id })])
  const open = period.status === 'open'
  // Denetim hr izinleri ister; izin yoksa neyin eksik olduğu sayfada yazar.
  const check = open ? await ctx.queries.ask(CheckPeriod, { periodId: period.id }).catch((error: unknown) => ({ people: 0, timesheets: 0, blockers: [(error as Error).message], warnings: [] })) : null
  return {
    check,
    slips: slips.map((s) => ({
      href: ctx.url('slips.print', { id: s.id }),
      cells: [s.employeeNo, s.employeeName, s.department, String(s.days), trMoney(s.gross), trMoney(s.net), trMoney(s.deductions), trMoney(s.payable), trMoney(s.employerCost)],
    })),
    fill: open && canFill ? ctx.url('periods.fill', { id: period.id }) : '',
    entries: canEnter ? ctx.url('periods.entries', { id: period.id }) : '',
    review: slips.length ? ctx.url('periods.review', { id: period.id }) : '',
    delivery: period.status === 'posted' && canSend ? ctx.url('periods.delivery', { id: period.id }) : '',
    print: slips.length ? ctx.url('slips.print-all', { id: period.id }) : '',
    reports: slips.length && canReport ? `${ctx.url('reports.index')}?period=${period.id}` : '',
  }
}

export async function fill(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const back = ctx.url('periods.show', { id })
  try {
    const r = await ctx.commands.dispatch(FillTimesheets, { periodId: id })
    return respond.redirect(`${back}?filled=${r.filled}&kept=${r.kept}`)
  } catch (error) {
    return respond.redirect(`${back}?failed=${encodeURIComponent(formFailure(error).message)}`)
  }
}

const tl = (text: string) => Money.parse(text, 'TRY')
export const slipView = (s: SlipDetailDto) => {
  const lines = (kind: 'earning' | 'deduction') => s.lines.filter((l) => l.kind === kind).map((l) => ({ name: l.name, quantity: l.quantity ? qty(l.quantity) : '', amount: trMoney(l.amount) }))
  const less = (a: string, b: string) => trMoney(tl(a).subtract(tl(b)).toDecimalString())
  return {
    title: `${s.employeeNo} · ${s.employeeName}`,
    draft: !s.isPosted,
    person: [
      { label: __('Dönem'), value: `${s.month} (${s.periodNumber})` },
      { label: __('Departman'), value: s.department },
      { label: __('SGK sicil no'), value: s.sgkNo },
      { label: __('Sigortalılık'), value: ContractSgkStatusOptions.find((o) => o.value === s.sgkStatus)?.label ?? '' },
      { label: __('Prim günü'), value: String(s.days) },
      ...(s.missingDays ? [{ label: __('Eksik gün / neden'), value: `${s.missingDays} / ${s.missingDayCode ?? ''}` }] : []),
      ...(s.startedOn ? [{ label: __('İşe giriş'), value: dmy(s.startedOn) }] : []),
      ...(s.endedOn ? [{ label: __('İşten çıkış'), value: dmy(s.endedOn) }] : []),
    ].filter((f) => f.value),
    earnings: lines('earning'),
    legal: [
      { name: __('SGK primi, işçi payı'), amount: trMoney(s.sgkEmployee) },
      { name: __('İşsizlik sigortası, işçi payı'), amount: trMoney(s.unemploymentEmployee) },
      { name: __('Gelir vergisi (istisna düşülmüş)'), amount: less(s.tax, s.taxExemption) },
      { name: __('Damga vergisi (istisna düşülmüş)'), amount: less(s.stamp, s.stampExemption) },
    ],
    deductions: lines('deduction'),
    bases: [
      { label: __('Prime esas kazanç'), value: trMoney(s.sgkBase) },
      { label: __('Gelir vergisi matrahı'), value: trMoney(s.taxBase) },
      { label: __('Kümülatif matrah'), value: trMoney(tl(s.taxPrior).add(tl(s.taxBase)).toDecimalString()) },
      { label: __('Asgari ücret GV istisnası'), value: trMoney(s.taxExemption) },
      { label: __('Asgari ücret DV istisnası'), value: trMoney(s.stampExemption) },
    ],
    gross: trMoney(s.gross),
    net: trMoney(s.net),
    payable: trMoney(s.payable),
  }
}

async function printView(ctx: HttpRequestContext, slips: readonly SlipDetailDto[], periodId: string): Promise<HttpResponse> {
  return respond.view('payroll::slips/print', {
    company: await ctx.queries.ask(GetPayrollLetterhead, {}),
    slips: slips.map(slipView),
    back: ctx.url('periods.show', { id: periodId }),
  })
}

export async function print(ctx: HttpRequestContext): Promise<HttpResponse> {
  const slip = await ctx.queries.ask(GetSlip, { id: ctx.params.id! })
  return printView(ctx, [slip], slip.periodId)
}
/** Dönemin bütün pusulaları, her biri ayrı sayfada */
export async function printAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const period = await ctx.queries.ask(GetPeriod, { id: ctx.params.id! })
  const slips: SlipDetailDto[] = []
  for (const s of await ctx.queries.ask(ListSlips, { periodId: period.id })) slips.push(await ctx.queries.ask(GetSlip, { id: s.id }))
  return printView(ctx, slips, period.id)
}
