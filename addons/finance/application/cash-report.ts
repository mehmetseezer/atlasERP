/**
 * Kasa raporu ve gün sonu (Modül Kitapçığı finance, iş kuralı 13 ve "Raporlar"). Gün sonu sayımı kasayı
 * kilitlemez ve farkı kendiliğinden kaydetmez: fark, kasa fişiyle elle düzeltilir. Sayımdan sonra
 * o güne hareket eklenirse kayıt "sayımdan sonra değişti" olarak işaretlenir.
 */
import { Money, NotFoundError, __ } from '@atlas/kernel'
import type { CommandHandlerRegistration, QueryHandlerRegistration } from '@atlas/sdk'
import {
  CloseCashDay,
  GetCashReport,
  type CashClosingDto,
  type CashDayDto,
  type CashReportDto,
} from '../contracts/index.ts'
import { cashboxFilter, movesOf, sumMoves } from './accounts.ts'
import { today, type FinanceDeps } from './deps.ts'
import { failOn, readAmount, readDate, readId, validator } from './documents.ts'
import { periodOf, readPeriod, type PeriodInput } from './reports.ts'
import type { CashClosingRow } from './rows.ts'

const toClosing = (c: CashClosingRow, closing: string): CashClosingDto => ({
  expected: c.expected,
  counted: c.counted,
  difference: c.difference,
  note: c.note,
  closedAt: c.closed_at,
  stale: c.expected !== closing,
})

export function cashReportQueryHandlers(deps: FinanceDeps) {
  const report: QueryHandlerRegistration<PeriodInput & { cashboxId?: string }, CashReportDto> = {
    query: GetCashReport,
    access: { permission: 'finance.cash.read' },
    validate: validator((r) => {
      const cashboxId = readId(r, 'cashboxId')
      return { ...readPeriod(r), ...(cashboxId ? { cashboxId } : {}) }
    }),
    async handle(input, ctx) {
      const period = periodOf(input, today(ctx))
      const visible = await cashboxFilter(ctx)
      const boxes = (
        await deps.t.cashboxes.find(input.cashboxId ? { id: input.cashboxId } : {}, { orderBy: [['code', 'asc']] })
      ).filter(visible)
      if (input.cashboxId && !boxes.length) throw new NotFoundError(__('Kasa bulunamadı.'))
      const cashboxes = await Promise.all(
        boxes.map(async (box) => {
          const [moves, closings] = await Promise.all([
            movesOf(deps, 'cashbox', box.id),
            deps.t.cashClosings.find({ cashbox_id: box.id }),
          ])
          const currency = box.currency_code
          const inPeriod = (row: { date: string }) => row.date >= period.from && row.date <= period.to
          const counts = new Map(closings.filter(inPeriod).map((c) => [c.date, c]))
          const byDate = Map.groupBy(moves.filter(inPeriod), (m) => m.date)
          const opening = sumMoves(
            moves.filter((m) => m.date < period.from),
            currency
          )
          let running = opening
          let [totalIn, totalOut] = [Money.zero(currency), Money.zero(currency)]
          const days = [...new Set([...byDate.keys(), ...counts.keys()])].sort().map((date): CashDayDto => {
            const start = running
            let [dayIn, dayOut] = [Money.zero(currency), Money.zero(currency)]
            for (const m of byDate.get(date) ?? []) {
              dayIn = dayIn.add(Money.parse(m.amount_in, currency))
              dayOut = dayOut.add(Money.parse(m.amount_out, currency))
            }
            running = running.add(dayIn).subtract(dayOut)
            totalIn = totalIn.add(dayIn)
            totalOut = totalOut.add(dayOut)
            const count = counts.get(date)
            const closing = running.toDecimalString()
            return {
              date,
              opening: start.toDecimalString(),
              totalIn: dayIn.toDecimalString(),
              totalOut: dayOut.toDecimalString(),
              closing,
              count: count ? toClosing(count, closing) : null,
            }
          })
          return {
            cashboxId: box.id,
            code: box.code,
            name: box.name,
            currencyCode: currency,
            isActive: box.is_active === 1,
            opening: opening.toDecimalString(),
            totalIn: totalIn.toDecimalString(),
            totalOut: totalOut.toDecimalString(),
            closing: running.toDecimalString(),
            days,
          }
        })
      )
      return { ...period, cashboxes }
    },
  }
  return [report]
}

type CloseInput = { cashboxId: string; date: string; counted: string; note?: string }

export function cashReportCommandHandlers(deps: FinanceDeps) {
  const close: CommandHandlerRegistration<CloseInput, CashClosingDto> = {
    command: CloseCashDay,
    access: { permission: 'finance.cash.manage' },
    validate: validator((r) => {
      const cashboxId = readId(r, 'cashboxId') ?? ''
      const date = readDate(r, 'date') ?? ''
      const note = r.text('note', { max: 500 })
      if (!cashboxId) r.issues.push({ path: 'cashboxId', message: __('zorunlu') })
      if (!date) r.issues.push({ path: 'date', message: __('zorunlu') })
      return { cashboxId, date, counted: readAmount(r, 'counted'), ...(note ? { note } : {}) }
    }),
    async handle(input, ctx) {
      // Kasa kilidi, sayım sırasında aynı kasaya hareket yazılmasını ve çift kaydı önler.
      const box = await deps.t.cashboxes.lockForUpdate({ id: input.cashboxId })
      if (!box || !(await cashboxFilter(ctx))(box)) throw new NotFoundError(__('Kasa bulunamadı.'))
      if (input.date > today(ctx)) failOn([{ path: 'date', message: __('ileri tarihli gün sonu alınamaz') }])
      const moves = (await movesOf(deps, 'cashbox', box.id)).filter((m) => m.date <= input.date)
      const expected = sumMoves(moves, box.currency_code)
      const counted = Money.parse(input.counted, box.currency_code)
      const difference = counted.subtract(expected)
      if (!difference.isZero() && !input.note)
        failOn([{ path: 'note', message: __('sayım farkı {toDecimalString}; açıklama zorunlu', { toDecimalString: difference.toDecimalString() }) }])
      const patch = {
        expected: expected.toDecimalString(),
        counted: counted.toDecimalString(),
        difference: difference.toDecimalString(),
        note: input.note ?? '',
        closed_by: ctx.principal?.userId ?? null,
        closed_at: ctx.now().toISOString(),
      }
      const before = await deps.t.cashClosings.findOne({ cashbox_id: box.id, date: input.date })
      if (before) await deps.t.cashClosings.updateVersioned({ id: before.id }, before.version, patch)
      else
        await deps.t.cashClosings.insert({
          id: ctx.newId(),
          company_id: ctx.companyId!,
          cashbox_id: box.id,
          date: input.date,
          ...patch,
          version: 1,
        })
      ctx.audit.resource('finance.cash-closing', `${box.id}/${input.date}`, {
        counted: { before: before?.counted ?? null, after: patch.counted },
        difference: { before: before?.difference ?? null, after: patch.difference },
      })
      return {
        expected: patch.expected,
        counted: patch.counted,
        difference: patch.difference,
        note: patch.note,
        closedAt: patch.closed_at,
        stale: false,
      }
    },
  }
  return [close]
}
