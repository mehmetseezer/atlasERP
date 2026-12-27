/** Vardiya açma, kasa hareketi ve kapanış sayımı (Modül Kitapçığı pos, iş kuralları 1 ve 6). */
import { ConflictError, NotFoundError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { AddCashMove, CloseShift, OpenShift, RetryShiftPosting, SetZReport, type ShiftDto } from '../contracts/index.ts'
import { money, sum, text } from '../domain/money.ts'
import { countShift, exceeds } from '../domain/shift.ts'
import { stationOf, useApproval, type Station } from './access.ts'
import { alert } from './alerts.ts'
import { SHIFT_RESOURCE, type PosDeps } from './deps.ts'
import { tl } from './payments.ts'
import { PostShiftJob } from './posting.ts'
import { amount, positive, readRegister } from './sale-input.ts'
import { loadSettings } from './settings.ts'
import { countedPayments, countedReceipts } from './shift-count.ts'
import { ShiftSequence, toShift, type ShiftRow } from './shift.ts'
import type { PosTables } from './tables.ts'

const CLOSE = { permission: 'pos.shift.close' } as const
/** Vardiyayı kendi kasiyeri ya da mağaza yöneticisi yönetir. */
async function manageable(t: PosTables, ctx: HandlerContext, shiftId: string): Promise<{ shift: ShiftRow; station: Station }> {
  const shift = await t.shifts.lockForUpdate({ id: shiftId })
  if (!shift) throw new NotFoundError(__('Vardiya bulunamadı.'))
  const station = await stationOf(t, ctx, shift.register_id)
  if (shift.cashier_id !== ctx.principal?.userId && station.member.role !== 'manager') throw new NotFoundError(__('Vardiya bulunamadı.'))
  return { shift, station }
}

export function shiftOperationHandlers(deps: PosDeps) {
  const { t } = deps
  const open: CommandHandlerRegistration<{ registerId: string; openingCash: string }, ShiftDto> = {
    command: OpenShift,
    access: { permission: 'pos.shift.open' },
    validate(input) {
      const r = new InputReader(input)
      const value = { registerId: readRegister(r), openingCash: amount(r, 'openingCash') }
      r.done()
      return value
    },
    async handle({ registerId, openingCash }, ctx) {
      const { register, store } = await stationOf(t, ctx, registerId)
      if (register.active !== 1 || store.active !== 1) throw new ConflictError(__('Pasif kasada ya da mağazada vardiya açılamaz.'))
      const current = await t.shifts.findOne({ register_id: register.id, status: 'open' })
      if (current) throw new ConflictError(__('Bu kasada {number} numaralı vardiya açık.', { number: current.number }))
      const now = ctx.now().toISOString()
      const row: ShiftRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(ShiftSequence.code),
        register_id: register.id,
        store_id: store.id,
        cashier_id: ctx.principal!.userId!,
        status: 'open',
        opened_at: now,
        opening_cash: text(money(openingCash)),
        closed_at: '',
        expected_cash: null,
        counted_cash: null,
        difference: null,
        approved_by_id: null,
        z_report_no: '',
        receipt_count: null,
        sales_total: null,
        return_total: null,
        cash_total: null,
        card_total: null,
        gift_total: null,
        invoice_id: null,
        return_invoice_id: null,
        post_error: '',
        note: '',
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await t.shifts.insert(row)
      ctx.audit.resource(SHIFT_RESOURCE, row.id, { status: { after: 'open' }, openingCash: { after: row.opening_cash } })
      return toShift(row)
    },
  }

  const readShift = (r: InputReader) => r.text('shiftId', { required: true, pattern: ID }) ?? ''
  const cashMove: CommandHandlerRegistration<{ shiftId: string; direction: 'in' | 'out'; amount: string; reason: string }, void> = {
    command: AddCashMove,
    access: CLOSE,
    validate(input) {
      const r = new InputReader(input)
      const value = {
        shiftId: readShift(r),
        direction: (r.text('direction', { required: true, pattern: /^(in|out)$/ }) ?? '') as 'in' | 'out',
        amount: positive(r, 'amount', amount(r, 'amount')),
        reason: r.text('reason', { required: true, max: 200 }) ?? '',
      }
      r.done()
      return value
    },
    async handle(input, ctx) {
      const { shift } = await manageable(t, ctx, input.shiftId)
      if (shift.status !== 'open') throw new ConflictError(__('Kasa hareketi yalnızca açık vardiyaya girilir.'))
      const moves = await t.cashMoves.find({ shift_id: shift.id })
      const { expected } = countShift(shift.opening_cash, await countedPayments(t, await countedReceipts(t, shift.id)), moves, '0')
      if (input.direction === 'out' && money(input.amount).compare(money(expected)) > 0) throw new ConflictError(__('Kasada {expected} var; daha fazlası çıkarılamaz.', { expected: tl(expected) }))
      await t.cashMoves.insert({
        id: ctx.newId(),
        company_id: shift.company_id,
        shift_id: shift.id,
        direction: input.direction,
        amount: text(money(input.amount)),
        reason: input.reason,
        created_by: ctx.principal?.userId ?? null,
        created_at: ctx.now().toISOString(),
      })
      ctx.audit.resource(SHIFT_RESOURCE, shift.id, { [input.direction === 'in' ? 'cashIn' : 'cashOut']: { after: `${input.amount} · ${input.reason}` } })
    },
  }

  const close: CommandHandlerRegistration<{ shiftId: string; countedCash: string; zReportNo?: string; note?: string; approvalId?: string }, ShiftDto> = {
    command: CloseShift,
    access: CLOSE,
    validate(input) {
      const r = new InputReader(input)
      const zReportNo = r.text('zReportNo', { max: 30 })
      const note = r.text('note', { max: 200 })
      const approvalId = r.text('approvalId', { pattern: ID })
      const value = { shiftId: readShift(r), countedCash: amount(r, 'countedCash'), ...(zReportNo ? { zReportNo } : {}), ...(note ? { note } : {}), ...(approvalId ? { approvalId } : {}) }
      r.done()
      return value
    },
    async handle(input, ctx) {
      const { shift, station } = await manageable(t, ctx, input.shiftId)
      if (shift.status !== 'open') throw new ConflictError(__('Vardiya zaten kapatılmış.'))
      const drafts = await t.receipts.count({ shift_id: shift.id, status: 'draft' })
      if (drafts) throw new ConflictError(__('Vardiyada tamamlanmamış {drafts} satış var; kapatmadan önce tamamlayın ya da silin.', { drafts }))
      const receipts = await countedReceipts(t, shift.id)
      const moves = await t.cashMoves.find({ shift_id: shift.id })
      const count = countShift(shift.opening_cash, await countedPayments(t, receipts), moves, input.countedCash)
      const { differenceLimit } = await loadSettings(t.settings)
      const over = exceeds(count.difference, differenceLimit)
      // Reddin ayrıntısı kasiyere farkı da söyler: sayımı yeniden yapabilir (iş kuralı 6).
      const approvedBy = over ? await useApproval(t, ctx, station, 'difference', input.approvalId, __('Kasa farkı {difference}; sınır {differenceLimit}.', { difference: tl(count.difference), differenceLimit: tl(differenceLimit) })) : null
      const totalOf = (kind: string) => text(sum(receipts.filter((r) => r.kind === kind).map((r) => r.total)))
      const now = ctx.now().toISOString()
      const change = {
        status: 'closing',
        closed_at: now,
        expected_cash: count.expected,
        counted_cash: text(money(input.countedCash)),
        difference: count.difference,
        approved_by_id: approvedBy,
        z_report_no: input.zReportNo ?? '',
        note: input.note ?? '',
        receipt_count: receipts.length,
        sales_total: totalOf('sale'),
        return_total: totalOf('return'),
        cash_total: count.cash,
        card_total: count.card,
        gift_total: count.gift,
        updated_at: now,
      }
      await t.shifts.updateVersioned({ id: shift.id }, shift.version, change)
      ctx.audit.resource(SHIFT_RESOURCE, shift.id, { status: { before: 'open', after: 'closing' }, difference: { after: count.difference } })
      if (over)
        await alert(ctx, [station.store.manager_id], {
          kind: 'pos.cash-difference',
          title: sourceText('{name}: kasa farkı {difference}', { name: station.register.name, difference: tl(count.difference) }),
          body: sourceText('{number} vardiyasında beklenen {expected}, sayılan {counted_cash}.', { number: shift.number, expected: tl(count.expected), counted_cash: tl(change.counted_cash) }),
          link: `/pos/shifts/${shift.id}`,
        })
      await ctx.jobs.enqueue(PostShiftJob, { shiftId: shift.id })
      return toShift((await t.shifts.findOne({ id: shift.id }))!)
    },
  }
  const retry: CommandHandlerRegistration<{ shiftId: string }, void> = {
    command: RetryShiftPosting,
    access: CLOSE,
    validate(input) {
      const r = new InputReader(input)
      const shiftId = readShift(r)
      r.done()
      return { shiftId }
    },
    async handle({ shiftId }, ctx) {
      const { shift } = await manageable(t, ctx, shiftId)
      if (shift.status !== 'closing') throw new ConflictError(__('Aktarım bekleyen vardiya değil.'))
      await t.shifts.update({ id: shift.id }, { post_error: '', updated_at: ctx.now().toISOString() })
      await ctx.jobs.enqueue(PostShiftJob, { shiftId: shift.id })
    },
  }
  const zReport: CommandHandlerRegistration<{ shiftId: string; zReportNo: string }, void> = {
    command: SetZReport,
    access: CLOSE,
    validate(input) {
      const r = new InputReader(input)
      const value = { shiftId: readShift(r), zReportNo: r.text('zReportNo', { required: true, max: 30 }) ?? '' }
      r.done()
      return value
    },
    async handle({ shiftId, zReportNo }, ctx) {
      const { shift } = await manageable(t, ctx, shiftId)
      if (shift.status === 'open') throw new ConflictError(__('Z raporu vardiya kapanınca girilir.'))
      await t.shifts.update({ id: shift.id }, { z_report_no: zReportNo, updated_at: ctx.now().toISOString() })
      ctx.audit.resource(SHIFT_RESOURCE, shift.id, { zReportNo: { before: shift.z_report_no, after: zReportNo } })
    },
  }
  return [open, cashMove, close, retry, zReport]
}
