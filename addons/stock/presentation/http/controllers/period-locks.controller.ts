/** Stok yönetimi · Değerleme · Dönem kilitleri: kilitli aya ve öncesine stok hareketi yazılamaz. */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListStockPeriodLocks, LockStockPeriod, UnlockStockPeriod } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PERIOD = /^\d{4}-\d{2}$/
/** Biten son ay */
function lastMonth(): string {
  const [y = 0, m = 0] = localDate(new Date()).split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}
const trDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

async function page(ctx: HttpRequestContext, extra: { failure?: FormFailure; saved?: string; period?: string } = {}): Promise<HttpResponse> {
  const [rows, canLock] = await Promise.all([ctx.queries.ask(ListStockPeriodLocks, {}), ctx.can('stock.valuation.close')])
  return respond.view(
    'stock::valuation/locks',
    {
      ...extra,
      period: extra.period ?? lastMonth(),
      canLock,
      rows: rows.map((r) => ({ ...r, locked: trDate(r.lockedAt) })),
      links: { lock: ctx.url('period-locks.store'), unlock: ctx.url('period-locks.unlock') },
    },
    extra.failure ? 422 : 200
  )
}

export function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const named = (v: unknown) => (typeof v === 'string' && PERIOD.test(v) ? v : '')
  const [locked, unlocked] = [named(ctx.query.locked), named(ctx.query.unlocked)]
  return page(ctx, locked ? { saved: __('{locked} kilitlendi; bu ay ve öncesine stok hareketi yazılamaz.', { locked }) } : unlocked ? { saved: __('{unlocked} kilidi açıldı.', { unlocked }) } : {})
}

export async function lock(ctx: HttpRequestContext): Promise<HttpResponse> {
  const period = str(ctx.body.period).trim()
  try {
    await ctx.commands.dispatch(LockStockPeriod, { period })
    return respond.redirect(`${ctx.url('period-locks.index')}?locked=${period}`)
  } catch (error) {
    return page(ctx, { failure: formFailure(error), period })
  }
}

export async function unlock(ctx: HttpRequestContext): Promise<HttpResponse> {
  const period = str(ctx.body.period)
  try {
    await ctx.commands.dispatch(UnlockStockPeriod, { period })
    return respond.redirect(`${ctx.url('period-locks.index')}?unlocked=${period}`)
  } catch (error) {
    return page(ctx, { failure: formFailure(error) })
  }
}
