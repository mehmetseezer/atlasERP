/** Fason üretim (ADR-0020): malzeme, deponun altındaki fasoncu lokasyonuna sevk edilir; satın almaya hizmet ihtiyacı bildirilir. */
import { ConflictError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetSubcontractMaterials,
  GetSubcontractServices,
  RequestSubcontractService,
  ReturnFromSubcontractor,
  ShipToSubcontractor,
  SubcontractChangedV1,
  SubcontractService,
  type RequestSubcontractServiceInput,
  type ShipToSubcontractorInput,
  type SourceRef,
  type SubcontractLine,
  type SubcontractMaterialDto,
  type SubcontractServiceInput,
  type SubcontractServices,
} from '../contracts/index.ts'
import { QTY, format, isDecimal, parse } from '../domain/decimal.ts'
import { LOCATION_RESOURCE, ORDER_REQUEST, PRODUCTION_POST, type StockDeps } from './deps.ts'
import { releaseUnbound } from './orders.ts'
import { readLines, readQty, readSource } from './production.ts'
import type { LocationRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { createTransfer, reserveLines, setStatus, validateTransfer } from './transfers.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/

const readLine = (lr: InputReader): SubcontractLine => ({
  sourceLineId: lr.text('sourceLineId', { required: true, max: 64 }) ?? '',
  variantId: lr.text('variantId', { required: true, pattern: ID }) ?? '',
  qty: readQty(lr),
})

/** Fasoncunun bu depodaki lokasyonu; yoksa undefined. */
export const subcontractLocation = (deps: StockDeps, warehouseId: string, partnerId: string) => deps.t.locations.findOne({ warehouse_id: warehouseId, partner_id: partnerId })

async function requireLocation(deps: StockDeps, warehouseId: string, partnerId: string): Promise<LocationRow> {
  const found = await subcontractLocation(deps, warehouseId, partnerId)
  if (!found) throw new ConflictError(__('Bu fasoncuya bu depodan malzeme gönderilmemiş.'))
  return found
}

async function ensureLocation(deps: StockDeps, ctx: HandlerContext, warehouseId: string, partner: ShipToSubcontractorInput['partner']): Promise<LocationRow> {
  const found = await subcontractLocation(deps, warehouseId, partner.id)
  if (found) return found
  const w = await deps.t.warehouses.findOne({ id: warehouseId })
  if (!w) throw new ConflictError(__('Depo bulunamadı.'))
  const now = ctx.now().toISOString()
  const code = `FASON-${partner.code}`
  const row: LocationRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    warehouse_id: w.id,
    parent_id: w.stock_location_id,
    code,
    path: `${w.code}/${code}`,
    name: __('Fason: {name}', { name: partner.name }),
    usage: 'internal',
    system_key: 'subcontract',
    partner_id: partner.id,
    is_blocked: 0,
    barcode: '',
    is_active: 1,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await deps.t.locations.insert(row)
  ctx.audit.resource(LOCATION_RESOURCE, row.id)
  return row
}

export function subcontractCommandHandlers(deps: StockDeps) {
  const ship: CommandHandlerRegistration<ShipToSubcontractorInput, { transferNo: string; status: 'ready' | 'waiting' }> = {
    command: ShipToSubcontractor,
    access: ORDER_REQUEST,
    validate(input) {
      const r = new InputReader(input)
      const source = readSource(r, input, 'source')
      const reservedFor = readSource(r, input, 'reservedFor')
      const warehouseId = r.text('warehouseId', { required: true, pattern: ID }) ?? ''
      const date = r.text('date', { required: true, pattern: DATE }) ?? ''
      const pr = new InputReader((input as { partner?: unknown } | null)?.partner ?? {})
      const partner = { id: pr.text('id', { required: true, pattern: ID }) ?? '', code: pr.text('code', { required: true, max: 60 }) ?? '', name: pr.text('name', { required: true, max: 200 }) ?? '' }
      r.absorb('partner', pr)
      const lines = readLines(r, input, readLine)
      r.done()
      return { source, reservedFor, warehouseId, partner, date, lines }
    },
    async handle(input, ctx) {
      const to = await ensureLocation(deps, ctx, input.warehouseId, input.partner)
      const lines = new Set(input.lines.map((l) => l.sourceLineId))
      await releaseUnbound(deps, ctx, input.reservedFor, lines)
      const t = await createTransfer(deps, ctx, {
        type: 'delivery',
        warehouseId: input.warehouseId,
        partnerId: input.partner.id,
        toLocationId: to.id,
        scheduledDate: input.date,
        source: input.source,
        notes: sourceText('Fason üretim için malzeme'),
        lines: input.lines,
      })
      const status = await reserveLines(deps, ctx, await loadSettings(deps), t)
      await setStatus(deps, ctx, t, status)
      return { transferNo: t.number, status }
    },
  }

  const takeBack: CommandHandlerRegistration<
    { source: SourceRef; warehouseId: string; partnerId: string; date: string; lines: readonly SubcontractLine[] },
    { transferNo: string }
  > = {
    command: ReturnFromSubcontractor,
    access: PRODUCTION_POST,
    validate(input) {
      const r = new InputReader(input)
      const source = readSource(r, input, 'source')
      const warehouseId = r.text('warehouseId', { required: true, pattern: ID }) ?? ''
      const partnerId = r.text('partnerId', { required: true, pattern: ID }) ?? ''
      const date = r.text('date', { required: true, pattern: DATE }) ?? ''
      const lines = readLines(r, input, readLine)
      r.done()
      return { source, warehouseId, partnerId, date, lines }
    },
    async handle(input, ctx) {
      const from = await requireLocation(deps, input.warehouseId, input.partnerId)
      const w = (await deps.t.warehouses.findOne({ id: input.warehouseId }))!
      const t = await createTransfer(deps, ctx, {
        type: 'internal',
        warehouseId: input.warehouseId,
        partnerId: input.partnerId,
        fromLocationId: from.id,
        toLocationId: w.stock_location_id,
        scheduledDate: input.date,
        source: input.source,
        notes: sourceText('Fasondan geri alınan malzeme'),
        lines: input.lines,
      })
      await deps.t.transfers.update({ id: t.id }, { status: 'ready' })
      await validateTransfer(deps, ctx, { id: t.id, date: input.date })
      return { transferNo: t.number }
    },
  }

  const request: CommandHandlerRegistration<RequestSubcontractServiceInput, void> = {
    command: RequestSubcontractService,
    access: ORDER_REQUEST,
    validate(input) {
      const r = new InputReader(input)
      const source = readSource(r, input, 'source')
      const warehouseId = r.text('warehouseId', { required: true, pattern: ID }) ?? ''
      const partnerId = r.text('partnerId', { required: true, pattern: ID }) ?? ''
      const serviceVariantId = r.text('serviceVariantId', { required: true, pattern: ID }) ?? ''
      const qty = readQty(r)
      const qtyReceived = r.text('qtyReceived', { required: true }) ?? ''
      if (qtyReceived && (!isDecimal(qtyReceived, QTY) || parse(qtyReceived, QTY) < 0n)) r.issues.push({ path: 'qtyReceived', message: __('eksi olmayan, en çok 3 ondalık') })
      const neededBy = r.text('neededBy', { pattern: DATE })
      const cancelled = r.bool('cancelled') ?? false
      r.done()
      return { source, warehouseId, partnerId, serviceVariantId, qty, qtyReceived, cancelled, ...(neededBy ? { neededBy } : {}) }
    },
    async handle(input, ctx) {
      ctx.publish(
        SubcontractChangedV1,
        {
          sourceType: input.source.type,
          sourceId: input.source.id,
          sourceNo: input.source.no ?? '',
          partnerId: input.partnerId,
          serviceVariantId: input.serviceVariantId,
          warehouseId: input.warehouseId,
          qty: input.qty,
          qtyReceived: input.qtyReceived,
          neededBy: input.neededBy ?? '',
          cancelled: input.cancelled ?? false,
        },
        { aggregateId: input.source.id }
      )
    },
  }
  return [ship, takeBack, request]
}

export function subcontractQueryHandlers(deps: StockDeps) {
  const materials: QueryHandlerRegistration<{ source: SourceRef }, readonly SubcontractMaterialDto[]> = {
    query: GetSubcontractMaterials,
    access: ORDER_REQUEST,
    validate(input) {
      const r = new InputReader(input)
      const source = readSource(r, input, 'source')
      r.done()
      return { source }
    },
    async handle({ source }) {
      const transfers = (await deps.t.transfers.find({ source_type: source.type, source_id: source.id })).filter((t) => t.status !== 'cancelled')
      const byId = new Map(transfers.map((t) => [t.id, t]))
      const totals = new Map<string, { shipping: bigint; delivered: bigint }>()
      const lines = transfers.length ? await deps.t.transferLines.select({ where: { transfer_id: { in: [...byId.keys()] } } }) : []
      for (const line of lines) {
        const t = byId.get(line.transfer_id)!
        const row = totals.get(line.source_line_id) ?? { shipping: 0n, delivered: 0n }
        // Kısmi doğrulamada kalan miktar ayrı emre (backorder) geçer.
        if (t.status !== 'done') row.shipping += parse(line.qty_demand, QTY) - parse(line.qty_done, QTY)
        else row.delivered += t.type === 'delivery' ? parse(line.qty_done, QTY) : -parse(line.qty_done, QTY)
        totals.set(line.source_line_id, row)
      }
      return [...totals].map(([sourceLineId, t]) => ({ sourceLineId, shipping: format(t.shipping, QTY), delivered: format(t.delivered, QTY) }))
    },
  }

  const services: QueryHandlerRegistration<SubcontractServiceInput, SubcontractServices> = {
    query: GetSubcontractServices,
    access: PRODUCTION_POST,
    async handle(input, ctx) {
      const found = await ctx.extensions.collect(SubcontractService, input)
      return { orders: found.flatMap((f) => f.orders), rates: found.flatMap((f) => f.rates) }
    },
  }
  return [materials, services]
}
