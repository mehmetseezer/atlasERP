/**
 * Üretim hareketleri (Modül Kitapçığı stock "Sözleşmeler"; manufacturing iş kuralları 3-5 ve 9): iş emrine malzeme
 * çıkışı, mamul girişi ve eksik malzemenin ikmal önerisi. Hareketler transfer emriyle aynı yoldan geçer; lot
 * seçimi, maliyet ve değerleme kuralları ortaktır.
 */
import { ConflictError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  ConsumeMaterials,
  GetMaterialCosts,
  ReceiveProduction,
  ReorderSuggestedV1,
  ReportShortage,
  type ConsumeMaterialsInput,
  type ConsumeMaterialsResult,
  type ProductionLot,
  type ReceiveProductionInput,
  type SourceRef,
} from '../contracts/index.ts'
import { COST, QTY, VALUE, format, isDecimal, min, parse } from '../domain/decimal.ts'
import { ORDER_REQUEST, PRODUCTION_POST, type StockDeps } from './deps.ts'
import { currentCost } from './moves.ts'
import { split } from './orders.ts'
import { expectedSupplies } from './planning.ts'
import { loadSettings } from './settings.ts'
import { incomingQty } from './stock-queries.ts'
import { createTransfer, validateTransfer } from './transfers.ts'

type Ctx = HandlerContext
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function readSource(r: InputReader, input: unknown, key: string): SourceRef {
  const sr = new InputReader((input as Record<string, unknown> | null)?.[key] ?? {})
  const type = sr.text('type', { required: true, max: 60, pattern: /^[a-z]+\.[a-z-]+$/ }) ?? ''
  const id = sr.text('id', { required: true, max: 64 }) ?? ''
  const no = sr.text('no', { max: 60 }) ?? ''
  for (const i of sr.issues) r.issues.push({ path: `${key}.${i.path}`, message: i.message })
  return { type, id, no }
}

export const readQty = (r: InputReader) => {
  const qty = r.text('qty', { required: true }) ?? ''
  if (qty && (!isDecimal(qty, QTY) || parse(qty, QTY) <= 0n)) r.issues.push({ path: 'qty', message: __('sıfırdan büyük, en çok 3 ondalık') })
  return qty
}

export function readLots(r: InputReader, input: unknown): { lots?: ProductionLot[] } {
  const raw = (input as { lots?: unknown } | null)?.lots
  if (raw === undefined) return {}
  if (!Array.isArray(raw)) {
    r.issues.push({ path: 'lots', message: __('dizi olmalı') })
    return {}
  }
  const lots = raw.map((x, i) => {
    const lr = new InputReader(x ?? {})
    const code = (lr.text('code', { required: true, max: 60 }) ?? '').trim()
    const qty = readQty(lr)
    const expiryDate = lr.text('expiryDate', { pattern: DATE })
    for (const issue of lr.issues) r.issues.push({ path: `lots.${i}.${issue.path}`, message: issue.message })
    return { code, qty, ...(expiryDate ? { expiryDate } : {}) }
  })
  return lots.length ? { lots } : {}
}

export function readLines<T>(r: InputReader, input: unknown, read: (lr: InputReader, raw: unknown) => T): T[] {
  const raw = (input as { lines?: unknown } | null)?.lines
  if (!Array.isArray(raw) || !raw.length) {
    r.issues.push({ path: 'lines', message: __('en az bir satır gerekli') })
    return []
  }
  return raw.map((x, i) => {
    const lr = new InputReader(x ?? {})
    const line = read(lr, x)
    for (const issue of lr.issues) r.issues.push({ path: `lines.${i}.${issue.path}`, message: issue.message })
    return line
  })
}

/** İş emrinin rezervasyonunu çıkış satırına bağlar; doğrulama onu tüketir, kalanı iş emrinde durur. */
async function bindReservation(deps: StockDeps, ctx: Ctx, source: SourceRef, sourceLineId: string, transferLineId: string, qty: bigint) {
  const rows = (await deps.t.reservations.find({ source_type: source.type, source_id: source.id, source_line_id: sourceLineId, status: 'active' })).filter(
    (r) => !r.transfer_line_id
  )
  const now = ctx.now().toISOString()
  let left = qty
  for (const r of rows) {
    if (left === 0n) return
    const have = parse(r.qty, QTY)
    const take = min(left, have)
    left -= take
    if (take === have) {
      await deps.t.reservations.update({ id: r.id }, { transfer_line_id: transferLineId, updated_at: now })
      continue
    }
    await deps.t.reservations.update({ id: r.id }, { qty: format(have - take, QTY), updated_at: now })
    await deps.t.reservations.insert({ ...r, id: ctx.newId(), qty: format(take, QTY), transfer_line_id: transferLineId, created_at: now, updated_at: now })
  }
}

export function productionCommandHandlers(deps: StockDeps) {
  const consume: CommandHandlerRegistration<ConsumeMaterialsInput, ConsumeMaterialsResult> = {
    command: ConsumeMaterials,
    access: PRODUCTION_POST,
    validate(input) {
      const r = new InputReader(input)
      const source = readSource(r, input, 'source')
      const warehouseId = r.text('warehouseId', { required: true, pattern: ID }) ?? ''
      const date = r.text('date', { required: true, pattern: DATE }) ?? ''
      const subcontractorId = r.text('subcontractorId', { pattern: ID })
      const lines = readLines(r, input, (lr, raw) => ({
        sourceLineId: lr.text('sourceLineId', { required: true, max: 64 }) ?? '',
        variantId: lr.text('variantId', { required: true, pattern: ID }) ?? '',
        qty: readQty(lr),
        ...readLots(lr, raw),
      }))
      r.done()
      return { source, warehouseId, date, lines, ...(subcontractorId ? { subcontractorId } : {}) }
    },
    async handle(input, ctx) {
      const { stocked, skipped } = await split(deps, input.lines)
      const none = skipped.map((sourceLineId) => ({ sourceLineId, value: format(0n, VALUE) }))
      if (!stocked.length) return { transferNo: null, lines: none }
      const from = input.subcontractorId ? await deps.t.locations.findOne({ warehouse_id: input.warehouseId, partner_id: input.subcontractorId }) : undefined
      if (input.subcontractorId && !from) throw new ConflictError(__('Malzeme bu fasoncuya gönderilmemiş.'))
      const t = await createTransfer(deps, ctx, {
        type: 'production_out',
        warehouseId: input.warehouseId,
        ...(from ? { fromLocationId: from.id } : {}),
        scheduledDate: input.date,
        source: input.source,
        lines: stocked.map((l) => ({ variantId: l.variantId, qty: l.qty, sourceLineId: l.sourceLineId })),
      })
      await deps.t.transfers.update({ id: t.id }, { status: 'ready' })
      const rows = await deps.t.transferLines.find({ transfer_id: t.id }, { orderBy: [['sequence', 'asc']] })
      // Fasoncudaki malzemenin rezervasyonu yoktur; depodaki rezervasyon, henüz gönderilmemiş kısımdır.
      if (!from) for (const row of rows) await bindReservation(deps, ctx, input.source, row.source_line_id, row.id, parse(row.qty_demand, QTY))
      await validateTransfer(deps, ctx, {
        id: t.id,
        date: input.date,
        lines: rows.map((row, i) => ({ lineId: row.id, qtyDone: row.qty_demand, ...(stocked[i]!.lots ? { lots: stocked[i]!.lots } : {}) })),
      })
      const moves = await deps.t.moves.find({ transfer_id: t.id })
      return {
        transferNo: t.number,
        lines: [
          ...rows.map((row) => ({
            sourceLineId: row.source_line_id,
            value: format(
              moves.filter((m) => m.transfer_line_id === row.id).reduce((sum, m) => sum + parse(m.value, VALUE), 0n),
              VALUE
            ),
          })),
          ...none,
        ],
      }
    },
  }

  const receive: CommandHandlerRegistration<ReceiveProductionInput, { readonly transferNo: string }> = {
    command: ReceiveProduction,
    access: PRODUCTION_POST,
    validate(input) {
      const r = new InputReader(input)
      const source = readSource(r, input, 'source')
      const warehouseId = r.text('warehouseId', { required: true, pattern: ID }) ?? ''
      const date = r.text('date', { required: true, pattern: DATE }) ?? ''
      const sourceLineId = r.text('sourceLineId', { required: true, max: 64 }) ?? ''
      const variantId = r.text('variantId', { required: true, pattern: ID }) ?? ''
      const qty = readQty(r)
      const unitCost = r.text('unitCost', { required: true }) ?? ''
      if (unitCost && (!isDecimal(unitCost, COST) || parse(unitCost, COST) < 0n)) r.issues.push({ path: 'unitCost', message: __('en çok 4 ondalık, eksi olamaz') })
      const lots = readLots(r, input)
      const reserveFor = (input as { reserveFor?: unknown } | null)?.reserveFor ? readSource(r, input, 'reserveFor') : undefined
      r.done()
      return { source, warehouseId, date, sourceLineId, variantId, qty, unitCost, ...lots, ...(reserveFor ? { reserveFor } : {}) }
    },
    async handle(input, ctx) {
      const t = await createTransfer(deps, ctx, {
        type: 'production_in',
        warehouseId: input.warehouseId,
        scheduledDate: input.date,
        source: input.source,
        lines: [{ variantId: input.variantId, qty: input.qty, sourceLineId: input.sourceLineId, unitCost: input.unitCost }],
      })
      await deps.t.transfers.update({ id: t.id }, { status: 'ready' })
      const [row] = await deps.t.transferLines.find({ transfer_id: t.id })
      await validateTransfer(deps, ctx, {
        id: t.id,
        date: input.date,
        lines: [{ lineId: row!.id, qtyDone: row!.qty_demand, ...(input.lots ? { lots: input.lots } : {}) }],
        ...(input.reserveFor ? { reserveFor: input.reserveFor } : {}),
      })
      return { transferNo: t.number }
    },
  }

  const shortage: CommandHandlerRegistration<
    { readonly source: SourceRef; readonly warehouseId: string; readonly lines: ReadonlyArray<{ readonly variantId: string; readonly qty: string }> },
    { readonly suggested: number }
  > = {
    command: ReportShortage,
    access: ORDER_REQUEST,
    validate(input) {
      const r = new InputReader(input)
      const source = readSource(r, input, 'source')
      const warehouseId = r.text('warehouseId', { required: true, pattern: ID }) ?? ''
      const lines = readLines(r, input, (lr) => ({ variantId: lr.text('variantId', { required: true, pattern: ID }) ?? '', qty: readQty(lr) }))
      r.done()
      return { source, warehouseId, lines }
    },
    async handle(input, ctx) {
      let suggested = 0
      // Onaya gönderilmiş talep ve siparişler yolda sayılır; hâlâ taslak olan ikmal önerisinin miktarı zaten güncellenir.
      const expected = (await expectedSupplies(deps, ctx)).supplies.filter((s) => !s.fromSuggestion && s.warehouseId === input.warehouseId)
      for (const l of input.lines) {
        const product = await deps.catalog.product(l.variantId)
        if (product?.type !== 'stockable') continue
        const qty = parse(l.qty, QTY) - (await incomingQty(deps, l.variantId, input.warehouseId)) - expected.filter((s) => s.variantId === l.variantId).reduce((sum, s) => sum + s.stockQty, 0n)
        if (qty <= 0n) continue
        ctx.publish(ReorderSuggestedV1, {
          variantId: l.variantId,
          warehouseId: input.warehouseId,
          qty: format(qty, QTY),
          route: product.canBeManufactured ? 'manufacture' : 'buy',
          ...(input.source.no ? { originRef: input.source.no } : {}),
        })
        suggested++
      }
      return { suggested }
    },
  }
  return [consume, receive, shortage]
}

export function productionQueryHandlers(deps: StockDeps) {
  const costs: QueryHandlerRegistration<
    { readonly warehouseId: string; readonly variantIds: readonly string[] },
    ReadonlyArray<{ readonly variantId: string; readonly unitCost: string }>
  > = {
    query: GetMaterialCosts,
    access: PRODUCTION_POST,
    validate(input) {
      const r = new InputReader(input)
      const warehouseId = r.text('warehouseId', { required: true, pattern: ID }) ?? ''
      const variantIds = r.list('variantIds')
      r.done()
      return { warehouseId, variantIds }
    },
    async handle(input) {
      const s = await loadSettings(deps)
      return Promise.all(
        [...new Set(input.variantIds)].map(async (variantId) => ({ variantId, unitCost: format(await currentCost(deps, s, variantId, input.warehouseId), COST) }))
      )
    },
  }
  return [costs]
}
