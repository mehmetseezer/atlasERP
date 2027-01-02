/**
 * Toplama ve paketleme (ADR-0043): adımlı sevkte mal önce raftan sevk alanına taşınır, üç adımda kolilenir, sonra yola
 * çıkar. Toplanan mal emre ayrılmış kalır; sevk doğrulaması yalnızca toplanan miktarı çıkarır.
 */
import { ConflictError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  AddPackage,
  GetPickList,
  GetWarehouseWork,
  ListPackages,
  PickTransfer,
  RemovePackage,
  UndoPick,
  type FlowTransferDto,
  type PackageDto,
  type PickTaskDto,
  type TransferDto,
  type ValidateLineInput,
  type WarehouseWorkDto,
} from '../contracts/index.ts'
import { QTY, format, isDecimal, parse } from '../domain/decimal.ts'
import { SEQUENCES, TRANSFER, TRANSFER_RESOURCE, type StockDeps } from './deps.ts'
import { postMove } from './moves.ts'
import type { StockProduct } from './ports/catalog.ts'
import { release, reserveQuant } from './reservations.ts'
import type { PackageRow, TransferLineRow, TransferRow } from './rows.ts'
import { requireScans } from './scan.ts'
import { loadSettings } from './settings.ts'
import { chooseQuants, isPicked, putBackPicked, quantKey, stagingOf } from './staging.ts'
import { locationMap } from './stock-queries.ts'
import { load, lotPlan, readValidate, reserveLines, setStatus, toDto, toStock } from './transfers.ts'

type Ctx = HandlerContext
const invalid = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])
const linesOf = (deps: StockDeps, id: string) => deps.t.transferLines.find({ transfer_id: id }, { orderBy: [['sequence', 'asc']] })

async function pick(deps: StockDeps, ctx: Ctx, t: TransferRow, given: readonly ValidateLineInput[] | undefined): Promise<TransferRow> {
  if (t.type !== 'delivery' || t.steps === 1) throw new ConflictError(__('{number} tek adımda sevk edilir; toplama gerekmez.', { number: t.number }))
  if (t.status !== 'ready' && t.status !== 'waiting') throw new ConflictError(__('{number} açık bir sevk emri değil; toplanamaz.', { number: t.number }))
  if (isPicked(t)) throw new ConflictError(__('{number} zaten toplandı.', { number: t.number }))
  const s = await loadSettings(deps)
  const lines = await linesOf(deps, t.id)
  const byId = new Map(given?.map((v) => [v.lineId, v]))
  for (const id of byId.keys()) if (!lines.some((l) => l.id === id)) throw invalid('lines', __('emirde olmayan satır'))
  if (s.barcode_required === 1) await requireScans(deps, lines, given)
  const out = await stagingOf(deps, ctx, (await deps.t.warehouses.findOne({ id: t.warehouse_id }))!, 'output')
  const all = await locationMap(deps)
  const own = new Map<string, Set<string>>()
  for (const l of lines) own.set(l.id, new Set((await release(deps, ctx, { transfer_line_id: l.id })).map(quantKey)))
  let any = false
  for (const line of lines) {
    const v = byId.get(line.id)
    const done = given ? parse(v?.qtyDone ?? '0', QTY) : parse(line.qty_demand, QTY)
    if (done === 0n) continue
    if (done > parse(line.qty_demand, QTY)) throw invalid(`lines.${line.sequence - 1}.qtyDone`, __('en çok {qty_demand}', { qty_demand: line.qty_demand }))
    const product = (await deps.catalog.product(line.variant_id))!
    const { choices, left } = await chooseQuants(deps, ctx, s, all, {
      product,
      from: all.get(line.from_location_id)!,
      ownerId: t.owner_id,
      qty: await toStock(deps, line, done, product.uomCode),
      plan: lotPlan(product, line, v, done, false),
      preferred: own.get(line.id)!,
    })
    if (left > 0n) throw new ConflictError(__('{code}: {QTY} {uomCode} rafta yok. Bulduğunuz miktarı girin; kalan için yeni emir açılır.', { code: product.code, QTY: format(left, QTY), uomCode: product.uomCode }))
    for (const c of choices) {
      await postMove(deps, ctx, s, {
        variantId: line.variant_id,
        productLabel: `${product.code} ${product.name}`,
        qty: c.qty,
        from: c.from,
        to: out,
        lot: c.lot,
        ownerId: t.owner_id,
        date: localDate(ctx.now()),
        transferId: t.id,
        transferLineId: null,
        reason: `${t.number} toplama`,
      })
      const q = (await deps.t.quants.findOne({ variant_id: line.variant_id, location_id: out.id, lot_id: c.lot?.id ?? null, owner_id: t.owner_id }))!
      await reserveQuant(deps, ctx, q, c.qty, t.warehouse_id, {
        variantId: line.variant_id,
        sourceType: t.source_type || 'stock.transfer',
        sourceId: t.source_id || t.id,
        sourceLineId: line.source_line_id,
        transferLineId: line.id,
      })
    }
    await deps.t.transferLines.update({ id: line.id }, { qty_picked: format(done, QTY) })
    any = true
  }
  if (!any) throw invalid('lines', __('en az bir satırda toplanan miktar girin'))
  await ctx.activity.note(TRANSFER_RESOURCE, t.id, sourceText('Mal sevk alanına toplandı.'))
  return setStatus(deps, ctx, t, 'ready', { stage: 'picked' })
}

/** Satır başına kolilenmemiş miktar */
async function unpacked(deps: StockDeps, lines: readonly TransferLineRow[], transferId: string): Promise<Map<string, bigint>> {
  const left = new Map(lines.map((l) => [l.id, parse(l.qty_picked, QTY)]))
  for (const p of await deps.t.packageLines.find({ transfer_id: transferId })) left.set(p.transfer_line_id, (left.get(p.transfer_line_id) ?? 0n) - parse(p.qty, QTY))
  return left
}

async function packagesOf(deps: StockDeps, transferId: string): Promise<PackageDto[]> {
  const lines = new Map((await linesOf(deps, transferId)).map((l) => [l.id, l]))
  const content = await deps.t.packageLines.find({ transfer_id: transferId })
  const products = new Map<string, StockProduct | undefined>()
  for (const l of lines.values()) if (!products.has(l.variant_id)) products.set(l.variant_id, await deps.catalog.product(l.variant_id))
  return (await deps.t.packages.find({ transfer_id: transferId }, { orderBy: [['number', 'asc']] })).map((p) => ({
    id: p.id,
    number: p.number,
    weight: p.weight,
    lines: content
      .filter((c) => c.package_id === p.id)
      .map((c) => {
        const line = lines.get(c.transfer_line_id)!
        const product = products.get(line.variant_id)
        return { transferLineId: line.id, variantCode: product?.code ?? '?', variantName: product?.name ?? __('Bilinmeyen ürün'), qty: c.qty, uomCode: line.uom_code }
      }),
  }))
}

/** Emirlere ayrılmış mal, raf sırasıyla */
async function pickTasks(deps: StockDeps, transfers: readonly TransferRow[]): Promise<PickTaskDto[]> {
  const all = await locationMap(deps)
  const products = new Map<string, StockProduct | undefined>()
  const tasks: PickTaskDto[] = []
  for (const t of transfers)
    for (const l of await linesOf(deps, t.id)) {
      if (!products.has(l.variant_id)) products.set(l.variant_id, await deps.catalog.product(l.variant_id))
      const p = products.get(l.variant_id)
      for (const r of await deps.t.reservations.find({ transfer_line_id: l.id, status: 'active' }))
        tasks.push({
          transferId: t.id,
          transferNo: t.number,
          warehouseId: t.warehouse_id,
          scheduledDate: t.scheduled_date,
          sourceNo: t.source_no,
          variantCode: p?.code ?? '?',
          variantName: p?.name ?? __('Bilinmeyen ürün'),
          locationPath: all.get(r.location_id)?.path ?? '',
          lotCode: r.lot_id ? ((await deps.t.lots.findOne({ id: r.lot_id }))?.code ?? null) : null,
          qty: r.qty,
          uomCode: p?.uomCode ?? l.uom_code,
        })
    }
  // Depoda tek turda toplanabilsin diye raf sırası; aynı rafta tarihi yakın olan önce.
  return tasks.sort((a, b) => a.locationPath.localeCompare(b.locationPath) || a.variantCode.localeCompare(b.variantCode) || a.scheduledDate.localeCompare(b.scheduledDate) || a.transferNo.localeCompare(b.transferNo))
}

export function pickPackQueryHandlers(deps: StockDeps) {
  const work: QueryHandlerRegistration<{ warehouseId?: string }, WarehouseWorkDto> = {
    query: GetWarehouseWork,
    access: TRANSFER.read,
    validate(input) {
      const r = new InputReader(input ?? {})
      const warehouseId = r.text('warehouseId', { pattern: ID })
      r.done()
      return warehouseId ? { warehouseId } : {}
    },
    async handle(input) {
      const open = await deps.t.transfers.select({
        where: { status: { in: ['waiting', 'ready'] }, type: { in: ['receipt', 'return_in', 'delivery', 'return_out', 'internal'] }, ...(input.warehouseId ? { warehouse_id: input.warehouseId } : {}) },
        orderBy: [['scheduled_date', 'asc'], ['number', 'asc']],
      })
      const flow = async (t: TransferRow): Promise<FlowTransferDto> => ({
        id: t.id,
        number: t.number,
        warehouseId: t.warehouse_id,
        scheduledDate: t.scheduled_date,
        sourceNo: t.source_no,
        partnerId: t.partner_id,
        type: t.type,
        status: t.status,
        lineCount: await deps.t.transferLines.count({ transfer_id: t.id }),
        packageCount: await deps.t.packages.count({ transfer_id: t.id }),
      })
      const toPick = open.filter((t) => t.type === 'delivery' && t.steps > 1 && !isPicked(t))
      const origins = new Map<string, string>()
      const inbound = open.filter((t) => t.stage === 'inspect' || t.stage === 'putaway')
      for (const t of inbound) if (t.origin_transfer_id) origins.set(t.id, (await deps.t.transfers.findOne({ id: t.origin_transfer_id }))?.number ?? '')
      const direct = (t: TransferRow) => t.status === 'ready' && ((t.type === 'delivery' && t.steps === 1) || t.type === 'return_out' || (t.type === 'internal' && !t.stage && t.steps === 2))
      return {
        receive: await Promise.all(open.filter((t) => t.type === 'receipt' || t.type === 'return_in' || t.stage === 'transit').map(async (t) => ({ ...(await flow(t)), fromTransit: t.stage === 'transit' }))),
        pickOrders: await Promise.all(toPick.map(flow)),
        pick: await pickTasks(deps, toPick),
        pack: await Promise.all(open.filter((t) => t.steps === 3 && t.stage === 'picked').map(flow)),
        ship: await Promise.all(open.filter((t) => t.stage === 'packed' || (t.steps === 2 && t.stage === 'picked') || direct(t)).map(flow)),
        putaway: await Promise.all(inbound.map(async (t) => ({ ...(await flow(t)), stage: t.stage as 'inspect' | 'putaway', originNo: origins.get(t.id) ?? '' }))),
      }
    },
  }
  const packages: QueryHandlerRegistration<{ transferId: string }, PackageDto[]> = {
    query: ListPackages,
    access: TRANSFER.read,
    validate(input) {
      const r = new InputReader(input)
      const transferId = r.text('transferId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { transferId }
    },
    handle: (input) => packagesOf(deps, input.transferId),
  }
  const pickList: QueryHandlerRegistration<{ readonly ids: readonly string[] }, PickTaskDto[]> = {
    query: GetPickList,
    access: TRANSFER.read,
    validate(input) {
      const r = new InputReader(input)
      const ids = r.list('ids', { pattern: ID, max: 200 })
      if (!ids.length) r.issues.push({ path: 'ids', message: __('en az bir emir seçin') })
      r.done()
      return { ids }
    },
    async handle(input) {
      const rows = await deps.t.transfers.select({ where: { id: { in: input.ids }, status: { in: ['waiting', 'ready'] } } })
      return pickTasks(deps, rows.filter((t) => !isPicked(t)))
    },
  }
  return [work, packages, pickList]
}

export function pickPackCommandHandlers(deps: StockDeps) {
  const idOnly = (input: unknown) => {
    const r = new InputReader(input)
    const id = r.text('id', { required: true, pattern: ID }) ?? ''
    r.done()
    return { id }
  }
  const pickCommand: CommandHandlerRegistration<{ readonly id: string; readonly lines?: readonly ValidateLineInput[] }, TransferDto> = {
    command: PickTransfer,
    access: TRANSFER.validate,
    validate: readValidate,
    handle: async (input, ctx) => toDto(deps, await pick(deps, ctx, await load(deps, input.id, true), input.lines)),
  }
  const undo: CommandHandlerRegistration<{ id: string }, TransferDto> = {
    command: UndoPick,
    access: TRANSFER.validate,
    validate: idOnly,
    async handle(input, ctx) {
      const t = await load(deps, input.id, true)
      if (t.status !== 'ready' || !isPicked(t)) throw new ConflictError(__('{number} için geri alınacak toplama yok.', { number: t.number }))
      const s = await loadSettings(deps)
      await putBackPicked(deps, ctx, s, t)
      return toDto(deps, await setStatus(deps, ctx, t, await reserveLines(deps, ctx, s, { ...t, stage: '' }), { stage: '' }))
    },
  }
  const add: CommandHandlerRegistration<{ readonly transferId: string; readonly weight?: string; readonly lines?: ReadonlyArray<{ readonly lineId: string; readonly qty: string }> }, PackageDto> = {
    command: AddPackage,
    access: TRANSFER.validate,
    validate(input) {
      const r = new InputReader(input)
      const transferId = r.text('transferId', { required: true, pattern: ID }) ?? ''
      const weight = r.text('weight', { max: 20 })?.replace(',', '.')
      if (weight && (!isDecimal(weight, QTY) || parse(weight, QTY) <= 0n)) r.issues.push({ path: 'weight', message: __('sıfırdan büyük, en çok 3 ondalık') })
      const raw = (input as { lines?: unknown }).lines
      const lines = Array.isArray(raw)
        ? raw.map((x, i) => {
            const lr = new InputReader(x ?? {})
            const lineId = lr.text('lineId', { required: true, pattern: ID }) ?? ''
            const qty = lr.text('qty', { required: true }) ?? ''
            if (qty && (!isDecimal(qty, QTY) || parse(qty, QTY) < 0n)) lr.issues.push({ path: 'qty', message: __('eksi olamaz, en çok 3 ondalık') })
            for (const issue of lr.issues) r.issues.push({ path: `lines.${i}.${issue.path}`, message: issue.message })
            return { lineId, qty }
          })
        : undefined
      r.done()
      return { transferId, ...(weight ? { weight } : {}), ...(lines ? { lines } : {}) }
    },
    async handle(input, ctx) {
      const t = await load(deps, input.transferId, true)
      if (t.status !== 'ready' || t.stage !== 'picked' || t.steps !== 3) throw new ConflictError(__('{number} paketleme adımında değil.', { number: t.number }))
      const lines = await linesOf(deps, t.id)
      const left = await unpacked(deps, lines, t.id)
      const content = (input.lines ? input.lines.map((l) => ({ id: l.lineId, qty: parse(l.qty, QTY) })) : [...left].map(([id, qty]) => ({ id, qty }))).filter((c) => c.qty > 0n)
      if (!content.length) throw invalid('lines', __('koliye en az bir ürün koyun'))
      for (const c of content) {
        const line = lines.find((l) => l.id === c.id)
        if (!line) throw invalid('lines', __('emirde olmayan satır'))
        if (c.qty > left.get(c.id)!) throw invalid(`lines.${line.sequence - 1}.qty`, __('en çok {QTY}', { QTY: format(left.get(c.id)!, QTY) }))
        left.set(c.id, left.get(c.id)! - c.qty)
      }
      const row: PackageRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        transfer_id: t.id,
        number: await ctx.sequences.next(SEQUENCES.package.code),
        weight: input.weight ? format(parse(input.weight, QTY), QTY) : '',
        created_at: ctx.now().toISOString(),
      }
      await deps.t.packages.insert(row)
      for (const c of content) await deps.t.packageLines.insert({ id: ctx.newId(), company_id: ctx.companyId!, package_id: row.id, transfer_id: t.id, transfer_line_id: c.id, qty: format(c.qty, QTY) })
      ctx.audit.resource(TRANSFER_RESOURCE, t.id)
      if ([...left.values()].every((v) => v === 0n)) await setStatus(deps, ctx, t, 'ready', { stage: 'packed' })
      return (await packagesOf(deps, t.id)).find((p) => p.id === row.id)!
    },
  }
  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: RemovePackage,
    access: TRANSFER.validate,
    validate: idOnly,
    async handle(input, ctx) {
      const p = await deps.t.packages.findOne({ id: input.id })
      if (!p) throw new NotFoundError(__('Koli bulunamadı.'))
      const t = await load(deps, p.transfer_id, true)
      if (t.status !== 'ready') throw new ConflictError(__('{number} sevk edildi; koli bozulamaz.', { number: t.number }))
      await deps.t.packageLines.delete({ package_id: p.id })
      await deps.t.packages.delete({ id: p.id })
      await setStatus(deps, ctx, t, 'ready', { stage: 'picked' })
    },
  }
  return [pickCommand, undo, add, remove]
}
