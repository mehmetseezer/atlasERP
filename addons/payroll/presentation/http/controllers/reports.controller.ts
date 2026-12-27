/** Bordro · Raporlar, yasal hazırlık listeleri, ödeme listesi ve banka dosyası. */
import { AuthorizationError, __, decimalText } from '@atlas/kernel'
import { respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetBankFile, GetPayrollReport, ListPeriods, PayrollReportOptions, PrepareBankFile, type PayrollReportKind, type PeriodDto } from '../../../contracts/index.ts'
import { formFailure, str, trMoney } from '../form-errors.ts'

const CSV = 'text/csv; charset=utf-8'
/** Hesaplanmış dönemler, en yeni önce; dönemleri görme izni rapor için de gerekir. */
const calculated = async (ctx: HttpRequestContext) =>
  (await ctx.can('payroll.period.read')) ? (await ctx.queries.ask(ListPeriods, {})).filter((p) => p.employeeCount !== null).sort((a, b) => (a.month < b.month ? 1 : -1)) : []

const pick = (ctx: HttpRequestContext, periods: readonly PeriodDto[], fallback: PayrollReportKind) => ({
  kind: PayrollReportOptions.find((o) => o.value === ctx.query.kind)?.value ?? fallback,
  period: periods.find((p) => p.id === ctx.query.period) ?? periods[0],
})

async function page(ctx: HttpRequestContext, fallback: PayrollReportKind, failure = ''): Promise<HttpResponse> {
  const periods = await calculated(ctx)
  const { kind, period } = pick(ctx, periods, fallback)
  const base = ctx.url('reports.index')
  const link = (k: string, id: string) => `${base}?${new URLSearchParams({ kind: k, period: id })}`
  const loaded = period
    ? await ctx.queries.ask(GetPayrollReport, { kind, periodId: period.id }).then(
        (report) => ({ report, message: failure }),
        (error: unknown) => {
          // Eksik hr izni ya da parametre sayfada yazar; dönem ve rapor yine seçilebilir.
          return { report: null, message: error instanceof AuthorizationError ? error.message : formFailure(error).message }
        }
      )
    : { report: null, message: failure }
  return respond.view(
    'payroll::reports/index',
    {
      failure: loaded.message ? { message: loaded.message, fields: {} } : null,
      report: loaded.report && {
        ...loaded.report,
        rows: loaded.report.rows.map((r) => r.map((c, i) => (loaded.report!.columns[i]!.isAmount ? trMoney(c) : c))),
        totals: loaded.report.totals.map((t) => (t ? trMoney(t) : '')),
      },
      title: PayrollReportOptions.find((o) => o.value === kind)!.label,
      kinds: period ? PayrollReportOptions.map((o) => ({ label: o.label, href: link(o.value, period.id), active: o.value === kind })) : [],
      periods: periods.map((p) => ({ label: p.month, href: link(kind, p.id), active: p.id === period?.id })),
      periodId: period?.id ?? '',
      exportUrl: period && loaded.report ? `${ctx.url('reports.export')}?${new URLSearchParams({ kind, period: period.id })}` : '',
      bankUrl: period?.status === 'posted' && kind === 'odeme' && (await ctx.can('payroll.payment.export')) ? ctx.url('reports.bank-file') : '',
    },
    failure ? 422 : undefined
  )
}

export const index = (ctx: HttpRequestContext) => page(ctx, 'icmal')
export const payments = (ctx: HttpRequestContext) => page(ctx, 'odeme')

const download = (name: string, header: readonly string[], rows: ReadonlyArray<readonly string[]>): HttpResponse => ({ kind: 'download', filename: `${name}.csv`, contentType: CSV, body: toCsv(header, rows) })

export async function exportCsv(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { kind, period } = pick(ctx, await calculated(ctx), 'icmal')
  if (!period) return respond.redirect(ctx.url('reports.index'))
  const report = await ctx.queries.ask(GetPayrollReport, { kind, periodId: period.id })
  return download(
    `bordro-${kind}-${period.month}`,
    report.columns.map((c) => c.label),
    report.rows.map((r) => r.map((c, i) => (report.columns[i]!.isAmount ? decimalText(c) : c)))
  )
}

export async function bankFile(ctx: HttpRequestContext): Promise<HttpResponse> {
  const periodId = str(ctx.body.period)
  try {
    await ctx.commands.dispatch(PrepareBankFile, { periodId })
  } catch (error) {
    return page({ ...ctx, query: { ...ctx.query, kind: 'odeme', period: periodId } }, 'odeme', error instanceof AuthorizationError ? error.message : formFailure(error).message)
  }
  const rows = await ctx.queries.ask(GetBankFile, { periodId })
  return download('banka-odeme-listesi', [__('Personel no'), __('Ad soyad'), 'IBAN', __('Tutar'), __('Açıklama')], rows.map((r) => [r.employeeNo, r.employeeName, r.iban, r.amount.replace('.', ','), r.description]))
}
