/** Satın alma · Raporlar · Tedarikçi değerlendirme (Modül Kitapçığı 15.1, 15.4 purchase_supplier_scores). */
import { __, translated, decimalText } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetSupplierScorecard,
  ListSupplierScores,
  RebuildSupplierScores,
  type SupplierScoreDto,
} from '../../../contracts/index.ts'
import { formFailure, str, trQty, type FormFailure } from '../form-errors.ts'

const MONTHS = translated([
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
])
const pct = (v: string) => (v ? `%${decimalText(v)}` : '–')
const signed = (v: string) => (v ? `${v.startsWith('-') ? '' : '+'}${pct(v)}` : '–')
const monthName = (p: string) => (p ? `${MONTHS[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}` : '')

/** Eşikler yalnızca görsel vurgu içindir: zamanında < %90, iade/red > %2, fiyat sapması > %1. */
function row(s: SupplierScoreDto) {
  return {
    ...s,
    month: monthName(s.period),
    onTime: pct(s.onTimeRate),
    onTimeLow: !!s.onTimeRate && Number(s.onTimeRate) < 90,
    onTimeDetail: s.receiptsMeasured ? `${s.receiptsOnTime}/${s.receiptsMeasured}` : '',
    returns: pct(s.returnRate),
    returnsHigh: !!s.returnRate && Number(s.returnRate) > 2,
    received: trQty(s.qtyReceived),
    quality: pct(s.qualityRejectRate),
    qualityHigh: !!s.qualityRejectRate && Number(s.qualityRejectRate) > 2,
    price: signed(s.priceVariance),
    priceHigh: !!s.priceVariance && Math.abs(Number(s.priceVariance)) > 1,
  }
}

const rangeOf = (ctx: HttpRequestContext) => {
  const from = str(ctx.query.from)
  const to = str(ctx.query.to)
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) }
}

export async function index(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; saved?: string } = {}
): Promise<HttpResponse> {
  const range = rangeOf(ctx)
  let failure = extra.failure
  let rows: SupplierScoreDto[] = []
  try {
    rows = await ctx.queries.ask(ListSupplierScores, range)
  } catch (error) {
    failure = formFailure(error)
  }
  return respond.view(
    'purchase::scores/index',
    {
      rows: rows.map((s) => ({
        ...row(s),
        url: `${ctx.url('scores.show', { supplierId: s.supplierId })}${ctx.query.from || ctx.query.to ? `?from=${str(ctx.query.from)}&to=${str(ctx.query.to)}` : ''}`,
      })),
      from: str(ctx.query.from),
      to: str(ctx.query.to),
      canRebuild: await ctx.can('purchase.settings.manage'),
      failure,
      saved:
        extra.saved ?? (ctx.query.saved === 'rebuild' ? __('Değerlendirme kayıtlardan yeniden hesaplandı.') : undefined),
      links: { self: ctx.url('scores.index'), rebuild: ctx.url('scores.rebuild') },
    },
    failure ? 422 : undefined
  )
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const card = await ctx.queries.ask(GetSupplierScorecard, { supplierId: ctx.params.supplierId!, ...rangeOf(ctx) })
  return respond.view('purchase::scores/show', {
    card,
    total: row(card.total),
    periods: card.periods.map(row),
    links: { index: ctx.url('scores.index') },
  })
}

export async function rebuild(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(RebuildSupplierScores, {})
    return respond.redirect(`${ctx.url('scores.index')}?saved=rebuild`)
  } catch (error) {
    return index(ctx, { failure: formFailure(error) })
  }
}
