/**
 * Karantina hareketleri (ADR-0028): kalite kararı malı karantinaya alır, serbest bırakır ya da hurdaya ayırır.
 * Taşımalar depo transferi emridir; hurda, sayım farkı gibi emirsiz harekettir ve değeri fire olarak yayımlanır.
 */
import { ConflictError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import {
  MoveToQuarantine,
  ReleaseFromQuarantine,
  ScrapFromQuarantine,
  ValuationPostedV1,
  type QuarantineInput,
  type QuarantineLine,
} from '../contracts/index.ts'
import { QTY, VALUE, format, min, parse } from '../domain/decimal.ts'
import { QUARANTINE_POST, type StockDeps } from './deps.ts'
import { postMove, type PostedMove } from './moves.ts'
import { readLines, readLots, readQty, readSource } from './production.ts'
import type { LocationRow, WarehouseRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { OWN } from './stock-queries.ts'
import { createTransfer, quarantineOf, validateTransfer } from './transfers.ts'

type Ctx = HandlerContext

function readInput(input: unknown): QuarantineInput {
  const r = new InputReader(input)
  const source = readSource(r, input, 'source')
  const warehouseId = r.text('warehouseId', { required: true, pattern: ID }) ?? ''
  const date = r.text('date', { required: true, pattern: /^\d{4}-\d{2}-\d{2}$/ }) ?? ''
  const lines = readLines(r, input, (lr, raw): QuarantineLine => ({
    variantId: lr.text('variantId', { required: true, pattern: ID }) ?? '',
    qty: readQty(lr),
    ...readLots(lr, raw),
  }))
  r.done()
  return { source, warehouseId, date, lines }
}

async function warehouseOf(deps: StockDeps, id: string): Promise<WarehouseRow> {
  const w = await deps.t.warehouses.findOne({ id })
  if (!w) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'warehouseId', message: __('depo bulunamadı') }])
  return w
}

async function moveBetween(deps: StockDeps, ctx: Ctx, input: QuarantineInput, from: string, to: string): Promise<{ transferNo: string }> {
  const t = await createTransfer(deps, ctx, {
    type: 'internal',
    warehouseId: input.warehouseId,
    fromLocationId: from,
    toLocationId: to,
    scheduledDate: input.date,
    source: input.source,
    lines: input.lines.map((l) => ({ variantId: l.variantId, qty: l.qty })),
  })
  await deps.t.transfers.update({ id: t.id }, { status: 'ready' })
  const rows = await deps.t.transferLines.find({ transfer_id: t.id }, { orderBy: [['sequence', 'asc']] })
  await validateTransfer(deps, ctx, {
    id: t.id,
    date: input.date,
    lines: rows.map((row, i) => {
      const lots = input.lines[i]!.lots
      return { lineId: row.id, qtyDone: row.qty_demand, ...(lots?.length ? { lots } : {}) }
    }),
  })
  return { transferNo: t.number }
}

/** Karantinadaki satırı lotlarına böler: verilen lotlar ya da eldekiler sırasıyla. */
async function pick(deps: StockDeps, from: LocationRow, line: QuarantineLine) {
  const lots = await deps.t.lots.find({ variant_id: line.variantId })
  if (line.lots?.length) {
    const total = line.lots.reduce((sum, l) => sum + parse(l.qty, QTY), 0n)
    if (total !== parse(line.qty, QTY)) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'lines', message: __('lot miktarları toplamı satır miktarı olmalı') }])
    return line.lots.map((l) => {
      const lot = lots.find((x) => x.code === l.code)
      if (!lot) throw new ConflictError(__('{code} lotu/serisi stokta yok.', { code: l.code }))
      return { lot, qty: parse(l.qty, QTY) }
    })
  }
  let left = parse(line.qty, QTY)
  const parts: Array<{ lot: (typeof lots)[number] | null; qty: bigint }> = []
  for (const q of await deps.t.quants.find({ variant_id: line.variantId, location_id: from.id, ...OWN })) {
    const take = min(left, parse(q.qty, QTY) - parse(q.reserved_qty, QTY))
    if (take <= 0n) continue
    parts.push({ lot: lots.find((x) => x.id === q.lot_id) ?? null, qty: take })
    left -= take
  }
  if (left > 0n) throw new ConflictError(__('{path} lokasyonunda yeterli miktar yok; eksik {QTY}.', { path: from.path, QTY: format(left, QTY) }))
  return parts
}

export function quarantineCommandHandlers(deps: StockDeps) {
  const hold: CommandHandlerRegistration<QuarantineInput, { readonly transferNo: string }> = {
    command: MoveToQuarantine,
    access: QUARANTINE_POST,
    validate: readInput,
    async handle(input, ctx) {
      const w = await warehouseOf(deps, input.warehouseId)
      return moveBetween(deps, ctx, input, w.stock_location_id, (await quarantineOf(deps, ctx, w)).id)
    },
  }
  const release: CommandHandlerRegistration<QuarantineInput, { readonly transferNo: string }> = {
    command: ReleaseFromQuarantine,
    access: QUARANTINE_POST,
    validate: readInput,
    async handle(input, ctx) {
      const w = await warehouseOf(deps, input.warehouseId)
      return moveBetween(deps, ctx, input, (await quarantineOf(deps, ctx, w)).id, w.stock_location_id)
    },
  }
  const scrap: CommandHandlerRegistration<QuarantineInput, { readonly value: string }> = {
    command: ScrapFromQuarantine,
    access: QUARANTINE_POST,
    validate: readInput,
    async handle(input, ctx) {
      const from = await quarantineOf(deps, ctx, await warehouseOf(deps, input.warehouseId))
      const to = await deps.t.locations.findOne({ system_key: 'scrap' })
      if (!to) throw new ConflictError(__('Hurda lokasyonu açılmamış; önce bir depo tanımlayın.'))
      const s = await loadSettings(deps)
      const posted: PostedMove[] = []
      for (const line of input.lines) {
        const product = await deps.catalog.product(line.variantId)
        if (!product) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'lines', message: __('ürün bulunamadı: {variantId}', { variantId: line.variantId }) }])
        for (const part of await pick(deps, from, line))
          posted.push(
            await postMove(deps, ctx, s, {
              variantId: line.variantId,
              productLabel: `${product.code} ${product.name}`,
              qty: part.qty,
              from,
              to,
              lot: part.lot,
              ownerId: null,
              date: input.date,
              transferId: null,
              transferLineId: null,
              reason: `${input.source.no} hurda`.trim(),
            })
          )
      }
      ctx.publish(ValuationPostedV1, {
        transferId: null,
        ...(input.source.no ? { documentNo: input.source.no } : {}),
        date: input.date,
        currencyCode: await deps.catalog.currencyCode(),
        entries: posted
          .flatMap((p) => p.valuations)
          .map((v) => ({ valuationId: v.id, moveId: v.move_id, variantId: v.variant_id, qty: v.qty, value: v.value, accountRole: v.account_role })),
      })
      return { value: format(posted.reduce((sum, p) => sum + parse(p.move.value, VALUE), 0n), VALUE) }
    },
  }
  return [hold, release, scrap]
}
