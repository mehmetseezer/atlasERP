/**
 * Tedarikçi değerlendirme (Modül Kitapçığı 15.1, 15.4 purchase_supplier_scores; quality 28 iş kuralı
 * 8). Okuma modeli tedarikçi × ay için tutulur ve kabul, fatura ve iade her işlendiğinde siparişin
 * değdiği dönemler baştan hesaplanır:
 *  - zamanında teslim: beklenen tarihi olan kabul hareketlerinden, kabul günü ≤ beklenen tarih olanlar;
 *  - iade oranı: dönemde onaylanan iade miktarı / dönemde kabul edilen miktar;
 *  - kalite red oranı: quality.supplier-score-updated.v1 ile gelen muayene ve red miktarı;
 *  - fiyat sapması: fatura birim fiyatının sipariş net birim fiyatından sapmalarının ortalaması.
 * Oranlar tam sayı aritmetiğiyle, yüzde ve bir ondalık yazılır.
 */
import { divideRounded, ValidationError, __ } from '@atlas/kernel'
import {
  localDate,
  defineCommand,
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  GetSupplierScorecard,
  ListSupplierScores,
  RebuildSupplierScores,
  type SupplierScoreDto,
  type SupplierScorecardDto,
} from '../contracts/index.ts'
import { netUnitPrice, qty, qtyText } from '../domain/purchase.ts'
import { O_RECORD, SETTINGS, today, type PurchaseDeps } from './deps.ts'
import type { SupplierScoreRow } from './rows.ts'
import { supplierNames } from './supplier-prices.ts'

type Ctx = Omit<HandlerContext, 'publish'>
const SCORE_READ = { permission: 'purchase.supplier-score.read' } as const
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/

export interface InboundQualityScore {
  readonly supplierId: string
  readonly period: string
  readonly qtyInspected: string
  readonly qtyRejected: string
}
/** İç komut: quality.supplier-score-updated.v1 olayını işler (yalnızca olay tüketicisi çağırır). */
export const RecordQualityScore = defineCommand<InboundQualityScore, void>('purchase.record-quality-score.v1')

const units = (text: string) => BigInt(qty(text).rescale(3).value)
const priceUnits = (text: string) => {
  const [int = '0', frac = ''] = text.replace('-', '').split('.')
  const v = BigInt(`${int}${frac.padEnd(4, '0').slice(0, 4)}`)
  return text.startsWith('-') ? -v : v
}
/** Onda bir hassasiyetle işaretli yüzde metni: -25 → "-2.5". */
function tenthsText(tenths: bigint): string {
  const neg = tenths < 0n
  const abs = neg ? -tenths : tenths
  return `${neg ? '-' : ''}${abs / 10n}.${abs % 10n}`
}
/** pay / payda × 100, bir ondalık; payda sıfırsa boş. */
export function rate(numerator: bigint, denominator: bigint): string {
  if (denominator === 0n) return ''
  return tenthsText(divideRounded(numerator * 1000n, denominator, 'half-up'))
}
/** Ölçek 3 tam sayı miktarı sade metne çevirir (kayan nokta kullanılmaz). */
function unitsText(v: bigint): string {
  const neg = v < 0n
  const abs = neg ? -v : v
  return qtyText(qty(`${neg ? '-' : ''}${abs / 1000n}.${(abs % 1000n).toString().padStart(3, '0')}`))
}
const parseTenths = (text: string) => (text ? BigInt(text.replace('.', '')) : 0n)

/** Kaydın Türkiye saatine göre ayı; ay dönümündeki gece kabulü önceki aya yazılmaz. */
const period = (at: string) => localDate(new Date(at)).slice(0, 7)

/** Tedarikçinin bir dönemdeki puanını baştan hesaplar ve yazar (kalite verisi korunur). */
export async function refreshSupplierScore(
  deps: PurchaseDeps,
  ctx: Ctx,
  supplierId: string,
  at: string
): Promise<void> {
  const orders = new Map((await deps.t.orders.find({ supplier_id: supplierId })).map((o) => [o.id, o]))
  const lines = new Map<string, Awaited<ReturnType<typeof deps.t.orderLines.find>>[number]>()
  let receiptsMeasured = 0
  let receiptsOnTime = 0
  let received = 0n
  let billsMeasured = 0
  let varianceBp = 0n
  for (const o of orders.values()) {
    const moves = (await deps.t.moves.find({ order_id: o.id })).filter(
      (m) => !m.is_cancelled && period(m.created_at) === at
    )
    if (!moves.length) continue
    for (const l of await deps.t.orderLines.find({ order_id: o.id })) lines.set(l.id, l)
    for (const m of moves) {
      const l = lines.get(m.order_line_id)
      if (!l) continue
      if (m.kind === 'receipt') {
        received += units(m.qty)
        const expected = l.expected_date || o.expected_date
        if (expected) {
          receiptsMeasured++
          if (localDate(new Date(m.created_at)) <= expected) receiptsOnTime++
        }
      } else if (m.unit_price) {
        const ordered = priceUnits(netUnitPrice(l.line_subtotal, l.qty_ordered))
        if (ordered === 0n) continue
        billsMeasured++
        varianceBp += divideRounded((priceUnits(m.unit_price) - ordered) * 10_000n, ordered, 'half-up')
      }
    }
  }
  let returned = 0n
  for (const r of await deps.t.returns.find({ supplier_id: supplierId, status: 'confirmed' })) {
    if (period(r.return_date) !== at) continue
    for (const l of await deps.t.returnLines.find({ return_id: r.id })) returned += units(l.qty)
  }
  const existing = await deps.t.supplierScores.findOne({ supplier_id: supplierId, period: at })
  const now = ctx.now().toISOString()
  const patch = {
    receipts_measured: receiptsMeasured,
    receipts_on_time: receiptsOnTime,
    on_time_rate: rate(BigInt(receiptsOnTime), BigInt(receiptsMeasured)),
    qty_received: unitsText(received),
    qty_returned: unitsText(returned),
    return_rate: rate(returned, received),
    bills_measured: billsMeasured,
    // Ortalama sapma: baz puan ortalaması → onda bir yüzde.
    price_variance: billsMeasured ? tenthsText(divideRounded(varianceBp, BigInt(billsMeasured) * 10n, 'half-up')) : '',
    updated_at: now,
  }
  if (existing) await deps.t.supplierScores.update({ id: existing.id }, patch)
  else
    await deps.t.supplierScores.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      supplier_id: supplierId,
      period: at,
      qty_inspected: '0',
      qty_rejected: '0',
      quality_reject_rate: '',
      version: 1,
      created_at: now,
      ...patch,
    })
}

/** Siparişin kabul, fatura ve iadelerinin değdiği bütün dönemleri yeniler (iptaller dahil). */
export async function refreshScoresForOrder(deps: PurchaseDeps, ctx: Ctx, orderId: string): Promise<void> {
  const o = await deps.t.orders.findOne({ id: orderId })
  if (!o) return
  const periods = new Set<string>()
  for (const m of await deps.t.moves.find({ order_id: o.id })) periods.add(period(m.created_at))
  for (const r of await deps.t.returns.find({ order_id: o.id })) if (r.return_date) periods.add(r.return_date.slice(0, 7))
  for (const p of periods) await refreshSupplierScore(deps, ctx, o.supplier_id, p)
}

// --- Toplama --------------------------------------------------------------------------------------

export function aggregate(
  rows: readonly SupplierScoreRow[],
  supplierId: string,
  supplierName: string,
  p: string
): SupplierScoreDto {
  let measured = 0
  let onTime = 0
  let received = 0n
  let returned = 0n
  let inspected = 0n
  let rejected = 0n
  let bills = 0
  let varianceWeighted = 0n
  for (const r of rows) {
    measured += r.receipts_measured
    onTime += r.receipts_on_time
    received += units(r.qty_received)
    returned += units(r.qty_returned)
    inspected += units(r.qty_inspected)
    rejected += units(r.qty_rejected)
    bills += r.bills_measured
    varianceWeighted += parseTenths(r.price_variance) * BigInt(r.bills_measured)
  }
  const text = unitsText
  return {
    supplierId,
    supplierName,
    period: p,
    receiptsMeasured: measured,
    receiptsOnTime: onTime,
    onTimeRate: rate(BigInt(onTime), BigInt(measured)),
    qtyReceived: text(received),
    qtyReturned: text(returned),
    returnRate: rate(returned, received),
    qtyInspected: text(inspected),
    qtyRejected: text(rejected),
    qualityRejectRate: rate(rejected, inspected),
    billsMeasured: bills,
    priceVariance: bills ? tenthsText(divideRounded(varianceWeighted, BigInt(bills), 'half-up')) : '',
  }
}

function range(ctx: Pick<HandlerContext, 'now'>, input: { from?: string; to?: string }) {
  const to = input.to ?? period(today(ctx))
  const [y, m] = to.split('-').map(Number) as [number, number]
  const back = new Date(Date.UTC(y, m - 12, 1)).toISOString()
  return { from: input.from ?? period(back), to }
}

function readRange(r: InputReader) {
  const from = r.text('from', { pattern: PERIOD, patternMessage: __('YYYY-AA') })
  const to = r.text('to', { pattern: PERIOD, patternMessage: __('YYYY-AA') })
  if (from && to && from > to) r.issues.push({ path: 'to', message: __('başlangıçtan önce olamaz') })
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) }
}

export function scoreQueryHandlers(deps: PurchaseDeps) {
  const list: QueryHandlerRegistration<{ from?: string; to?: string }, SupplierScoreDto[]> = {
    query: ListSupplierScores,
    access: SCORE_READ,
    validate(input) {
      const r = new InputReader(input ?? {})
      const out = readRange(r)
      r.done()
      return out
    },
    async handle(input, ctx) {
      const { from, to } = range(ctx, input)
      const [rows, names] = await Promise.all([deps.t.supplierScores.find({}), supplierNames(deps)])
      const bySupplier = new Map<string, SupplierScoreRow[]>()
      for (const r of rows.filter((x) => x.period >= from && x.period <= to))
        bySupplier.set(r.supplier_id, [...(bySupplier.get(r.supplier_id) ?? []), r])
      return [...bySupplier]
        .map(([id, list]) => aggregate(list, id, names.get(id)?.name ?? '', ''))
        .sort((a, b) => a.supplierName.localeCompare(b.supplierName, 'tr'))
    },
  }
  const card: QueryHandlerRegistration<{ supplierId: string; from?: string; to?: string }, SupplierScorecardDto> = {
    query: GetSupplierScorecard,
    access: SCORE_READ,
    validate(input) {
      const r = new InputReader(input)
      const supplierId = r.text('supplierId', { required: true, pattern: ID }) ?? ''
      const out = readRange(r)
      r.done()
      return { supplierId, ...out }
    },
    async handle(input, ctx) {
      const { from, to } = range(ctx, input)
      const supplier = await deps.partners.get(input.supplierId)
      const name = supplier?.name ?? ''
      const rows = (await deps.t.supplierScores.find({ supplier_id: input.supplierId }))
        .filter((x) => x.period >= from && x.period <= to)
        .sort((a, b) => b.period.localeCompare(a.period))
      return {
        supplierId: input.supplierId,
        supplierName: name,
        total: aggregate(rows, input.supplierId, name, ''),
        periods: rows.map((r) => aggregate([r], input.supplierId, name, r.period)),
      }
    },
  }
  return [list, card]
}

export function scoreCommandHandlers(deps: PurchaseDeps) {
  const quality: CommandHandlerRegistration<InboundQualityScore, void> = {
    command: RecordQualityScore,
    access: O_RECORD,
    async handle(input, ctx) {
      const inspected = units(input.qtyInspected)
      const rejected = units(input.qtyRejected)
      if (rejected > inspected) throw new ValidationError(__('Red miktarı muayene miktarını aşamaz.'), [])
      const existing = await deps.t.supplierScores.findOne({ supplier_id: input.supplierId, period: input.period })
      if (!existing) await refreshSupplierScore(deps, ctx, input.supplierId, input.period)
      const row = (await deps.t.supplierScores.findOne({ supplier_id: input.supplierId, period: input.period }))!
      // quality dönemin güncel toplamını yayımlar: üzerine yazılır.
      await deps.t.supplierScores.update(
        { id: row.id },
        {
          qty_inspected: qtyText(qty(input.qtyInspected)),
          qty_rejected: qtyText(qty(input.qtyRejected)),
          quality_reject_rate: rate(rejected, inspected),
          updated_at: ctx.now().toISOString(),
        }
      )
    },
  }
  const rebuild: CommandHandlerRegistration<Record<string, never>, { periods: number }> = {
    command: RebuildSupplierScores,
    access: SETTINGS,
    validate(input) {
      new InputReader(input ?? {}).done()
      return {}
    },
    async handle(_input, ctx) {
      const keys = new Set<string>()
      const orders = new Map((await deps.t.orders.find({})).map((o) => [o.id, o]))
      for (const m of await deps.t.moves.find({})) {
        const o = orders.get(m.order_id)
        if (o) keys.add(`${o.supplier_id}|${period(m.created_at)}`)
      }
      for (const r of await deps.t.returns.find({}))
        if (r.return_date) keys.add(`${r.supplier_id}|${period(r.return_date)}`)
      for (const s of await deps.t.supplierScores.find({})) keys.add(`${s.supplier_id}|${s.period}`)
      for (const key of keys) {
        const [supplierId, p] = key.split('|') as [string, string]
        await refreshSupplierScore(deps, ctx, supplierId, p)
      }
      return { periods: keys.size }
    },
  }
  return [quality, rebuild]
}
