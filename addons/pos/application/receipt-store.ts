/** Fişin satır ve ödemeleriyle okunup yazılması; satış, askı ve iade aynı yoldan geçer. */
import { ConflictError, NotFoundError, __ } from '@atlas/kernel'
import { localDate, type HandlerContext } from '@atlas/sdk'
import { ReceiptPaidV1, type ReceiptKind } from '../contracts/index.ts'
import type { Station } from './access.ts'
import type { PaymentRow, ReceiptLineRow } from './detail-rows.ts'
import { RECEIPT_RESOURCE } from './deps.ts'
import { ReceiptSequence, type ReceiptRow } from './receipt.ts'
import type { ShiftRow } from './shift.ts'
import type { PosTables } from './tables.ts'
import { receiptTotals } from '../domain/pricing.ts'

export type LineDraft = Omit<ReceiptLineRow, 'id' | 'company_id' | 'receipt_id' | 'sequence'>
export type PaymentDraft = Omit<PaymentRow, 'id' | 'company_id' | 'receipt_id'>

const CLOCK = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', timeStyle: 'medium' })
export const clock = (at: Date) => CLOCK.format(at)

/** Kasanın açık vardiyası (iş kuralı 1); başkasının vardiyasında yalnızca mağaza yöneticisi işlem yapar. */
export async function openShiftOf(t: PosTables, ctx: Pick<HandlerContext, 'principal'>, station: Station): Promise<ShiftRow> {
  const shift = await t.shifts.findOne({ register_id: station.register.id, status: 'open' })
  if (!shift) throw new ConflictError(__('Bu kasada açık vardiya yok. Satıştan önce vardiya açın.'))
  if (shift.cashier_id !== ctx.principal?.userId && station.member.role !== 'manager') throw new ConflictError(__('Kasada {number} numaralı başka bir kasiyerin vardiyası açık; önce o vardiya kapanmalı.', { number: shift.number }))
  return shift
}

export const linesOf = (t: PosTables, receiptId: string) => t.receiptLines.find({ receipt_id: receiptId }, { orderBy: [['sequence', 'asc']] })
export const paymentsOf = (t: PosTables, receiptId: string) => t.payments.find({ receipt_id: receiptId })

export async function requireReceipt(t: PosTables, id: string): Promise<ReceiptRow> {
  const row = await t.receipts.lockForUpdate({ id })
  if (!row) throw new NotFoundError(__('Fiş bulunamadı.'))
  return row
}

interface Header {
  readonly uuid: string
  readonly kind: ReceiptKind
  readonly station: Station
  readonly shift: ShiftRow
  /** Satışın gerçekleştiği an */
  readonly at: Date
  readonly partnerId?: string | undefined
}

/** Fişi taslak açar ya da aynı kimlikli taslağın içeriğini değiştirir. Ödeme ve belge bilgisi `settle` ile yazılır. */
export async function writeDraft(t: PosTables, ctx: HandlerContext, h: Header, lines: readonly LineDraft[], payments: readonly PaymentDraft[], extra: Partial<ReceiptRow> = {}): Promise<ReceiptRow> {
  const before = await t.receipts.lockForUpdate({ offline_uuid: h.uuid })
  if (before && before.status !== 'draft') throw new ConflictError(__('Bu satış {number} numarasıyla zaten kaydedildi.', { number: before.number }))
  const now = ctx.now().toISOString()
  const totals = receiptTotals(lines)
  const values = {
    kind: h.kind,
    shift_id: h.shift.id,
    register_id: h.station.register.id,
    store_id: h.station.store.id,
    cashier_id: ctx.principal?.userId ?? h.shift.cashier_id,
    partner_id: h.partnerId ?? null,
    sold_on: localDate(h.at),
    sold_at: clock(h.at),
    subtotal: totals.subtotal,
    discount_total: totals.discount,
    tax_total: totals.tax,
    total: totals.total,
    ecr_status: '',
    ...extra,
    updated_at: now,
  }
  if (before) {
    await t.receiptLines.delete({ receipt_id: before.id })
    await t.payments.delete({ receipt_id: before.id })
    await t.receipts.update({ id: before.id }, values)
  }
  const row: ReceiptRow = before
    ? { ...before, ...values }
    : {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(ReceiptSequence.code),
        status: 'draft',
        ecr_receipt_no: '',
        earchive_no: '',
        original_id: '',
        gift_card_id: '',
        approved_by_id: '',
        offline: 0,
        offline_uuid: h.uuid,
        buyer: '',
        review_note: '',
        notes: '',
        stock_moved: 0,
        version: 1,
        created_at: now,
        ...values,
      }
  if (!before) await t.receipts.insert(row)
  const own = { company_id: row.company_id, receipt_id: row.id }
  for (const [i, line] of lines.entries()) await t.receiptLines.insert({ id: ctx.newId(), ...own, sequence: i + 1, ...line })
  for (const payment of payments) await t.payments.insert({ id: ctx.newId(), ...own, ...payment })
  return row
}

/** Fiş ödendi: kayıt kesinleşir ve olay yayımlanır. */
export async function markPaid(t: PosTables, ctx: HandlerContext, row: ReceiptRow, patch: Partial<ReceiptRow>): Promise<ReceiptRow> {
  const change = { ...patch, status: 'paid', updated_at: ctx.now().toISOString() }
  await t.receipts.update({ id: row.id }, { ...change, version: row.version + 1 })
  const after: ReceiptRow = { ...row, ...change, version: row.version + 1 }
  ctx.publish(
    ReceiptPaidV1,
    {
      receiptId: after.id,
      number: after.number,
      kind: after.kind ?? 'sale',
      storeId: after.store_id,
      registerId: after.register_id!,
      shiftId: after.shift_id!,
      ...(after.partner_id ? { partnerId: after.partner_id } : {}),
      soldOn: after.sold_on!,
      total: after.total!,
    },
    { aggregateId: after.id }
  )
  ctx.audit.resource(RECEIPT_RESOURCE, after.id, { number: { after: after.number }, total: { after: after.total }, status: { before: row.status, after: 'paid' } })
  return after
}
