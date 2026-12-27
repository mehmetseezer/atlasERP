/** Genel muhasebe · Dönem · Yıl sonu kapanışı: yıl listesi, önizleme, kapatma ve geri alma. */
import { __, translated, decimalText } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { CloseFiscalYear, GetYearEnd, ListFiscalYears, ReopenFiscalYear, type YearEndDto } from '../../../contracts/index.ts'
import { dmy, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import { YEAR_STATUS } from '../labels.ts'

const amount = (v: string) => (/[1-9]/.test(v) ? trMoney(v) : '')

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const years = await ctx.queries.ask(ListFiscalYears, {})
  return respond.view('accounting::year-end/index', {
    rows: years.map((y) => ({
      year: y.year,
      badge: YEAR_STATUS[y.status],
      locked: y.periods.filter((p) => p.status === 'locked').length,
      entries: y.periods.reduce((n, p) => n + p.entryCount, 0),
      drafts: y.periods.reduce((n, p) => n + p.draftCount, 0),
      href: ctx.url('year-end.show', { id: y.id }),
    })),
    links: { periods: ctx.url('periods.index') },
  })
}

const SAVED: Record<string, string> = translated({
  close: 'Mali yıl kapatıldı: kapanış ve açılış fişleri kesinleşti, yılın bütün dönemleri kilitlendi.',
  reopen: 'Kapanış geri alındı: ters fişler oluştu, mali yıl ve Aralık dönemi yeniden açıldı.',
})

async function page(ctx: HttpRequestContext, failure?: FormFailure): Promise<HttpResponse> {
  const id = ctx.params.id!
  const typed = str(failure ? ctx.body.tax : ctx.query.tax).trim()
  let shown = failure
  let y: YearEndDto
  try {
    y = await ctx.queries.ask(GetYearEnd, { fiscalYearId: id, ...(typed ? { tax: typed } : {}) })
  } catch (error) {
    // Geçersiz karşılık tutarı alanında gösterilir; önizleme önerilen tutarla açılır.
    const invalid = formFailure(error)
    if (!invalid.fields.tax) throw error
    shown ??= invalid
    y = await ctx.queries.ask(GetYearEnd, { fiscalYearId: id })
  }
  const canEntry = await ctx.can('accounting.entry.read')
  const closed = y.status === 'closed'
  const loss = y.netProfit.startsWith('-')
  const saved = shown ? undefined : SAVED[str(ctx.query.saved)]
  return respond.view(
    'accounting::year-end/show',
    {
      ...(shown ? { failure: shown } : {}),
      ...(saved ? { saved } : {}),
      year: y.year,
      version: y.version,
      closed,
      badge: YEAR_STATUS[y.status],
      problems: y.problems,
      warnings: y.warnings,
      canClose: !closed && !y.problems.length,
      canReopen: closed && !y.problems.length,
      profitBeforeTax: y.profitBeforeTax,
      tax: typed || decimalText(y.tax),
      suggested: amount(y.suggestedTax),
      reason: failure ? str(ctx.body.reason) : '',
      tiles: [
        { title: __('Vergi öncesi sonuç'), value: trMoney(y.profitBeforeTax), icon: 'ti ti-chart-bar' },
        { title: __('Vergi karşılığı'), value: trMoney(y.totalTax), icon: 'ti ti-receipt-tax' },
        {
          title: loss ? __('Dönem net zararı (591)') : __('Dönem net kârı (590)'),
          value: trMoney(y.netProfit.replace('-', '')),
          icon: 'ti ti-chart-line',
          alert: loss,
        },
      ],
      entries: y.entries.map((e, i) => ({
        no: i + 1,
        title: e.title,
        date: dmy(e.date),
        total: trMoney(e.total),
        number: e.entry?.number ?? '',
        href: e.entry && canEntry ? ctx.url('entries.show', { id: e.entry.id }) : '',
        lines: e.lines.map((l) => ({ ...l, debit: amount(l.debit), credit: amount(l.credit) })),
      })),
      links: {
        index: ctx.url('year-end.index'),
        self: ctx.url('year-end.show', { id }),
        close: ctx.url('year-end.close', { id }),
        reopen: ctx.url('year-end.reopen', { id }),
      },
    },
    shown ? 422 : 200
  )
}
export const show = (ctx: HttpRequestContext) => page(ctx)

async function run(ctx: HttpRequestContext, saved: string, action: () => Promise<unknown>): Promise<HttpResponse> {
  try {
    await action()
  } catch (error) {
    return page(ctx, formFailure(error))
  }
  return respond.redirect(`${ctx.url('year-end.show', { id: ctx.params.id! })}?saved=${saved}`)
}
export const close = (ctx: HttpRequestContext) =>
  run(ctx, 'close', () =>
    ctx.commands.dispatch(CloseFiscalYear, {
      fiscalYearId: ctx.params.id!,
      version: Number(ctx.body.version),
      profitBeforeTax: str(ctx.body.profitBeforeTax),
      // Boş bırakılan tutar "karşılık yok" demektir; öneri yalnızca önizlemede uygulanır.
      tax: str(ctx.body.tax).trim() || '0',
    })
  )
export const reopen = (ctx: HttpRequestContext) =>
  run(ctx, 'reopen', () =>
    ctx.commands.dispatch(ReopenFiscalYear, { fiscalYearId: ctx.params.id!, reason: str(ctx.body.reason) })
  )
