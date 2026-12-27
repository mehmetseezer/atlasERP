/** İade ve iptal (Modül Kitapçığı pos, iş kuralı 9 ve "Durum makinesi"). İade kendi fişiyle, iptal fişin kendisinde kaydedilir. */
import { ConflictError, NotFoundError, ValidationError, __, sourceText, decimalText } from '@atlas/kernel'
import { ID, InputReader, compareDecimals, localDate, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { FindReturnable, GetVoidRequest, RegisterReturn, VoidReceipt, type ReceiptDto, type ReturnInput, type ReturnableDto } from '../contracts/index.ts'
import { money, sum, text } from '../domain/money.ts'
import { lineTotals, refundOf, splitTax } from '../domain/pricing.ts'
import { stationOf, useApproval, type Station } from './access.ts'
import type { ReceiptLineRow } from './detail-rows.ts'
import { RECEIPT_RESOURCE, type PosDeps, type StockOrder } from './deps.ts'
import { redeem } from './gift-cards.ts'
import { checkPayments, paymentDraft } from './payments.ts'
import { linesOf, markPaid, openShiftOf, paymentsOf, requireReceipt, writeDraft, type LineDraft } from './receipt-store.ts'
import { toReceipt, type ReceiptRow } from './receipt.ts'
import { UOM, each, quantity, readRegister, readUuid } from './sale-input.ts'
import { loadSettings } from './settings.ts'
import type { PosTables } from './tables.ts'

const RETURN = { permission: 'pos.terminal.return' } as const
const VOID = { permission: 'pos.terminal.void' } as const
const DEVICE_PRINTED = 'printed'

/** Satırın bugüne kadar iade edilen miktarı ve tutarı */
async function returnedOf(t: PosTables, lineId: string): Promise<{ qty: string; total: string }> {
  const rows = await t.receiptLines.find({ original_line_id: lineId })
  let qty = 0
  const totals: string[] = []
  for (const l of rows) {
    if ((await t.receipts.findOne({ id: l.receipt_id }))?.status !== 'paid') continue
    qty += Math.round(Number(l.qty) * 1000)
    totals.push(l.total)
  }
  return { qty: thousandths(qty), total: text(sum(totals)) }
}
const thousandths = (value: number) => `${Math.trunc(value / 1000)}.${String(value % 1000).padStart(3, '0')}`
const minus = (a: string, b: string) => thousandths(Math.round(Number(a) * 1000) - Math.round(Number(b) * 1000))
const plainQty = (value: string) => (value.includes('.') ? value.replace(/\.?0+$/, '') : value)

const isReturnable = (r: ReceiptRow) => r.kind === 'sale' && (r.status === 'paid' || r.status === 'returned')

async function returnable(t: PosTables, row: ReceiptRow): Promise<Array<{ line: ReceiptLineRow; before: { qty: string; total: string }; left: string }>> {
  const out = []
  for (const line of await linesOf(t, row.id)) {
    const before = await returnedOf(t, line.id)
    out.push({ line, before, left: minus(line.qty, before.qty) })
  }
  return out
}

/** İade edilen satırlar: asıl fişten, fişsizse bugünkü liste fiyatından. */
async function returnLines(deps: PosDeps, station: Station, input: ReturnInput, original: ReceiptRow | undefined, date: string): Promise<LineDraft[]> {
  if (original) {
    const lines = await returnable(deps.t, original)
    const seen = new Set<string>()
    return input.lines.map((l, i) => {
      const found = lines.find((x) => x.line.id === l.lineId)
      if (!found || seen.has(l.lineId!)) throw new ValidationError(__('Geçersiz girdi'), [{ path: `lines.${i}.lineId`, message: __('fişte bu satır yok ya da iki kez seçildi') }])
      seen.add(l.lineId!)
      if (compareDecimals(l.qty, found.left) > 0) throw new ConflictError(__('{name}: en çok {replace} iade edilebilir.', { name: found.line.name, replace: decimalText(plainQty(found.left)) }))
      const total = refundOf(found.line, found.before, l.qty)
      const { net, tax } = splitTax(money(total), found.line.tax_rate)
      const { id: _id, company_id: _company, receipt_id: _receipt, sequence: _sequence, ...copy } = found.line
      return { ...copy, qty: l.qty, discount: '0.00', net: text(net), tax: text(tax), total, original_line_id: found.line.id, lots: lotsOf(l) }
    })
  }
  return Promise.all(
    input.lines.map(async (l, i): Promise<LineDraft> => {
      if (!l.variantId || !l.uomCode) throw new ValidationError(__('Geçersiz girdi'), [{ path: `lines.${i}.variantId`, message: __('ürün seçin') }])
      const item = await deps.s.price({ variantId: l.variantId, uomCode: l.uomCode, qty: l.qty }, station.store.pricelist_id, date)
      const totals = lineTotals({ qty: l.qty, unitPrice: item.unitPrice, discountRate: '0', taxRate: item.taxRate })
      return {
        variant_id: item.variantId,
        barcode: '',
        code: item.code,
        name: item.name,
        qty: l.qty,
        uom_code: item.uomCode,
        unit_price: item.unitPrice,
        discount_rate: '0',
        discount: '0.00',
        tax_id: item.taxId,
        tax_rate: item.taxRate,
        net: totals.net,
        tax: totals.tax,
        total: totals.total,
        original_line_id: '',
        lots: lotsOf(l),
      }
    })
  )
}

const lotsOf = (l: { readonly lot?: string; readonly qty: string }) => JSON.stringify(l.lot ? [{ code: l.lot, qty: l.qty }] : [])

async function stockOrder(deps: PosDeps, station: Station, row: ReceiptRow): Promise<StockOrder> {
  return {
    source: { type: 'pos.receipt', id: row.id, no: row.number },
    warehouseId: station.store.warehouse_id,
    partnerId: row.partner_id ?? station.store.customer_id,
    date: row.sold_on!,
    allowNegative: false,
    complete: true,
    lines: (await linesOf(deps.t, row.id)).map((l) => ({ id: l.id, variantId: l.variant_id, qty: l.qty, uomCode: l.uom_code, lots: JSON.parse(l.lots) as Array<{ code: string; qty: string }> })),
  }
}

export function returnHandlers(deps: PosDeps) {
  const { t } = deps
  const find: QueryHandlerRegistration<{ registerId: string; number: string }, ReturnableDto> = {
    query: FindReturnable,
    access: RETURN,
    validate(input) {
      const r = new InputReader(input)
      const value = { registerId: readRegister(r), number: r.text('number', { required: true, max: 30 }) ?? '' }
      r.done()
      return value
    },
    async handle({ registerId, number }, ctx) {
      const { store } = await stationOf(t, ctx, registerId)
      const key = number.toUpperCase()
      const candidates = [await t.receipts.findOne({ number: key }), await t.receipts.findOne({ earchive_no: key }), ...(await t.receipts.find({ ecr_receipt_no: number, store_id: store.id }, { orderBy: [['created_at', 'desc']] }))]
      const row = candidates.find((r) => r && isReturnable(r))
      if (!row) throw new NotFoundError(__('{number} numaralı satış fişi bulunamadı.', { number }))
      const catalog = new Map((await deps.s.catalog(store.pricelist_id, localDate(ctx.now()))).map((i) => [i.variantId, i.tracked]))
      return {
        receiptId: row.id,
        number: row.number,
        soldOn: row.sold_on!,
        lines: (await returnable(t, row)).flatMap(({ line, before, left }) =>
          compareDecimals(left, '0') > 0
            ? [{ lineId: line.id, variantId: line.variant_id, name: line.name, uomCode: line.uom_code, tracked: catalog.get(line.variant_id) ?? false, qty: plainQty(left), total: refundOf(line, before, left) }]
            : []
        ),
      }
    },
  }
  const register: CommandHandlerRegistration<ReturnInput, ReceiptDto> = {
    command: RegisterReturn,
    access: RETURN,
    validate(input) {
      const r = new InputReader(input)
      const receiptId = r.text('receiptId', { pattern: ID })
      const approvalId = r.text('approvalId', { pattern: ID })
      const value = {
        uuid: readUuid(r),
        registerId: readRegister(r),
        method: (r.text('method', { required: true, pattern: /^(cash|card)$/ }) ?? '') as 'cash' | 'card',
        reason: r.text('reason', { required: true, max: 200 }) ?? '',
        lines: each(r, input, 'lines', (l) => {
          const lineId = l.text('lineId', { required: !!receiptId, pattern: ID })
          const variantId = l.text('variantId', { required: !receiptId, pattern: ID })
          const uomCode = l.text('uomCode', { required: !receiptId, pattern: UOM })
          const lot = l.text('lot', { max: 60 })
          return { qty: quantity(l), ...(lineId ? { lineId } : {}), ...(variantId ? { variantId } : {}), ...(uomCode ? { uomCode } : {}), ...(lot ? { lot } : {}) }
        }),
        ...(receiptId ? { receiptId } : {}),
        ...(approvalId ? { approvalId } : {}),
      }
      r.done()
      return value
    },
    async handle(input, ctx) {
      const existing = await t.receipts.findOne({ offline_uuid: input.uuid })
      if (existing) return toReceipt(existing)
      const station = await stationOf(t, ctx, input.registerId)
      const shift = await openShiftOf(t, ctx, station)
      const original = input.receiptId ? await requireReceipt(t, input.receiptId) : undefined
      if (original && !isReturnable(original)) throw new ConflictError(__('Bu fiş iade edilemez.'))
      let approvedBy = ''
      if (!original) {
        if (!(await loadSettings(t.settings)).returnWithoutReceipt) throw new ConflictError(__('Fişsiz iade kapalı; asıl fişin numarasını girin.'))
        approvedBy = await useApproval(t, ctx, station, 'return', input.approvalId, __('Fişsiz iade.'))
      }
      const at = ctx.now()
      const lines = await returnLines(deps, station, input, original, localDate(at))
      const total = text(sum(lines.map((l) => l.total)))
      const payment = { method: input.method, amount: total }
      checkPayments([payment], total, station.register.card_account_id)
      const row = await writeDraft(t, ctx, { uuid: input.uuid, kind: 'return', station, shift, at, partnerId: original?.partner_id ?? undefined }, lines, [paymentDraft(payment)], {
        original_id: original?.id ?? '',
        approved_by_id: approvedBy,
        notes: input.reason,
        // İade edilen e-Arşiv için alıcıdan gider pusulası ya da iade faturası alınır; bunu mağaza düzenler.
        review_note: original?.earchive_no ? sourceText('{earchive_no} numaralı e-Arşiv iade edildi; gider pusulası ya da alıcının iade faturası gerekir', { earchive_no: original.earchive_no }) : '',
      })
      const immediate = (await loadSettings(t.settings)).stockTiming === 'immediate'
      if (immediate) await deps.s.takeBack(await stockOrder(deps, station, row))
      const paid = await markPaid(t, ctx, row, { stock_moved: immediate ? 1 : 0 })
      if (original && (await returnable(t, original)).every((x) => compareDecimals(x.left, '0') <= 0) && original.status === 'paid') {
        await t.receipts.update({ id: original.id }, { status: 'returned', version: original.version + 1, updated_at: at.toISOString() })
        ctx.audit.resource(RECEIPT_RESOURCE, original.id, { status: { before: 'paid', after: 'returned' } })
      }
      return toReceipt(paid)
    },
  }

  /** İptal yalnızca fişin kendi vardiyasında ve iadesi yokken yapılır. */
  async function voidable(ctx: Pick<HandlerContext, 'principal' | 'can' | 'now'>, id: string): Promise<{ row: ReceiptRow; station: Station }> {
    const row = await t.receipts.findOne({ id })
    if (!row) throw new NotFoundError(__('Fiş bulunamadı.'))
    const station = await stationOf(t, ctx, row.register_id!)
    const shift = await openShiftOf(t, ctx, station)
    if (row.kind === 'return') throw new ConflictError(__('İade fişi iptal edilemez.'))
    if (row.status !== 'paid') throw new ConflictError(__('Yalnızca ödenmiş ve iadesi olmayan fiş iptal edilir.'))
    if (row.shift_id !== shift.id) throw new ConflictError(__('Fişin vardiyası kapanmış; iptal yerine iade yapın.'))
    if (await t.receipts.count({ original_id: row.id, status: 'paid' })) throw new ConflictError(__('Fişten iade yapılmış; iptal edilemez.'))
    if (row.kind === 'gift_card') {
      const card = await t.giftCards.findOne({ id: row.gift_card_id })
      if (card && card.balance !== card.amount) throw new ConflictError(__('Hediye çeki kullanılmış; satışı iptal edilemez.'))
    }
    return { row, station }
  }
  const request: QueryHandlerRegistration<{ id: string }, { ecr?: { providerCode: string; deviceId: string; model: string; receiptNo: string } }> = {
    query: GetVoidRequest,
    access: VOID,
    async handle({ id }, ctx) {
      const { row, station } = await voidable(ctx, id)
      const { register: device } = station
      return row.ecr_status === DEVICE_PRINTED ? { ecr: { providerCode: device.ecr_provider, deviceId: device.ecr_device_id, model: device.ecr_model, receiptNo: row.ecr_receipt_no } } : {}
    },
  }
  const cancel: CommandHandlerRegistration<{ id: string; reason: string }, ReceiptDto> = {
    command: VoidReceipt,
    access: VOID,
    validate(input) {
      const r = new InputReader(input)
      const value = { id: r.text('id', { required: true, pattern: ID }) ?? '', reason: r.text('reason', { required: true, max: 200 }) ?? '' }
      r.done()
      return value
    },
    async handle({ id, reason }, ctx) {
      const { row, station } = await voidable(ctx, id)
      await redeem.restore(t, ctx, await paymentsOf(t, id))
      if (row.kind === 'gift_card') await t.giftCards.update({ id: row.gift_card_id }, { active: 0, balance: '0.00', updated_at: ctx.now().toISOString() })
      else if (row.stock_moved === 1) await deps.s.undoDelivery(await stockOrder(deps, station, row))
      if (row.earchive_no) await deps.s.earchive()?.cancel(id, reason)
      const change = { status: 'voided', notes: [row.notes, sourceText('İptal: {reason}', { reason })].filter(Boolean).join('\n'), version: row.version + 1, updated_at: ctx.now().toISOString() }
      await t.receipts.update({ id }, change)
      ctx.audit.resource(RECEIPT_RESOURCE, id, { status: { before: row.status, after: 'voided' }, reason: { after: reason } })
      return toReceipt({ ...row, ...change })
    },
  }
  return { commands: [register, cancel], queries: [find, request] }
}
