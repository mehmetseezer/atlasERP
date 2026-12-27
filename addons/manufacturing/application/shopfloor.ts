/** Atölye komutları (iş kuralları 4-6): operasyon başlat, duraklat, bitir; malzeme tüket; üretim bildir. */
import { ConcurrencyError, DomainError, NotFoundError, ValidationError, __, sourceText, translated } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import {
  ConsumeWorkOrderMaterials,
  FinishOperation,
  PauseOperation,
  ReportProduction,
  ReserveWorkOrderMaterials,
  StartOperation,
  type ConsumeWorkOrderMaterialsInput,
  type ReportProductionInput,
  type WorkOrderDto,
} from '../contracts/index.ts'
import { MINUTES, QTY, VALUE, format, isDecimal, parse } from '../domain/decimal.ts'
import { maxOutput } from '../domain/planning.ts'
import type { ProductionDeps } from './ports.ts'
import type { WoMaterialRow, WoOperationRow } from './production-rows.ts'
import {
  assertWorking,
  backflush,
  closeOperation,
  complete,
  consume,
  isFinished,
  materialsOf,
  operationsOf,
  report,
  reserveMissing,
  reserveWaiting,
  show,
  start,
  workedMinutes,
  type Consumption,
  type WorkOrderPatch,
} from './production.ts'
import { loadSettings } from './settings.ts'
import { isSubcontract } from './subcontract-rules.ts'
import { toWorkOrder, writeWorkOrder, type WorkOrderRow } from './work-order.ts'

const OPERATE = { permission: 'manufacturing.shopfloor.operate' } as const
const RESOURCE = 'manufacturing.work-order'
const DATE = /^\d{4}-\d{2}-\d{2}$/
const MAX_SERIALS = 1000

type Ref = { id: string; version: number }
type OperationRef = Ref & { operationId: string; operatorId?: string }

export const readRef = (r: InputReader): Ref => ({ id: r.text('id', { required: true, pattern: ID }) ?? '', version: r.int('version', { required: true, min: 1 }) ?? 0 })

const readOperator = (r: InputReader): { operatorId?: string } => {
  const operatorId = r.text('operatorId', { pattern: ID })
  return operatorId ? { operatorId } : {}
}

/** Sıfır ya da büyük miktar; boşsa undefined */
export function readQty(r: InputReader, key: string, required = false): string | undefined {
  const text = r.text(key, { required, max: 20 })?.replace(',', '.') || undefined
  if (text !== undefined && (!isDecimal(text, QTY) || parse(text, QTY) < 0n)) r.issues.push({ path: key, message: __('en çok 3 ondalıklı, eksi olmayan sayı') })
  return text
}

/** Miktarın birimin ondalık basamağına uyduğunu denetler (adette kesirli bildirim olmaz). */
export async function assertUnit(deps: ProductionDeps, uomCode: string, values: ReadonlyArray<{ readonly path: string; readonly qty: bigint }>) {
  const decimals = await deps.products.decimals(uomCode)
  const step = 10n ** BigInt(Math.max(0, QTY - decimals))
  const wrong = values.filter((v) => v.qty % step !== 0n)
  if (wrong.length) throw new ValidationError(__('Geçersiz girdi'), wrong.map((v) => ({ path: v.path, message: decimals ? __('en çok {decimals} ondalık', { decimals }) : __('tam sayı olmalı') })))
}

async function assertOperator(deps: ProductionDeps, operatorId: string | undefined): Promise<void> {
  if (operatorId && (await deps.t.operators.findOne({ id: operatorId }))?.active !== 1) throw new ValidationError(__('Operatör bulunamadı ya da etkin değil; kartı yeniden okutun.'), [])
}

/** İş emrini kilitler ve sürümünü denetler; serbest iş emri ilk işlemde üretime geçer. */
export async function lock(deps: ProductionDeps, input: Ref): Promise<WorkOrderRow> {
  const row = await deps.t.workOrders.lockForUpdate({ id: input.id })
  if (!row) throw new NotFoundError(__('İş emri bulunamadı.'))
  if (row.version !== input.version) throw new ConcurrencyError(__('İş emri siz çalışırken değişti; sayfayı yenileyin.'))
  assertWorking(row)
  return row
}
export const begin = async (deps: ProductionDeps, ctx: HandlerContext, row: WorkOrderRow): Promise<WorkOrderPatch> => ({ ...(await start(deps, ctx, row)), status: 'in_progress' })

const LABELS: Readonly<Record<string, string>> = translated({ pending: 'sırada', ready: 'hazır', in_progress: 'sürüyor', paused: 'duraklatıldı', done: 'bitti' })

/** Sıra zorunluysa önceki operasyonlar bitmiş olmalı (iş kuralı 6). */
export async function assertTurn(deps: ProductionDeps, op: WoOperationRow, all: readonly WoOperationRow[]) {
  const previous = all.find((o) => o.sequence < op.sequence && o.status !== 'done')
  if (previous && (await loadSettings(deps.t.settings)).enforceSequence) throw new DomainError(__('Önce "{name}" operasyonu bitmeli.', { name: previous.name }))
}

export function shopfloorCommandHandlers(deps: ProductionDeps) {
  async function pick(input: OperationRef): Promise<{ wo: WorkOrderRow; op: WoOperationRow; all: WoOperationRow[] }> {
    const wo = await lock(deps, input)
    const all = await operationsOf(deps, wo.id)
    const op = all.find((o) => o.id === input.operationId)
    if (!op) throw new NotFoundError(__('Operasyon bulunamadı.'))
    if (isSubcontract(op)) throw new DomainError(__('"{name}" fason operasyondur; iş emrinin Fason bölümünden gönderilir ve teslim alınır.', { name: op.name }))
    return { wo, op, all }
  }
  const operation = <I extends OperationRef>(
    command: CommandHandlerRegistration<I, WorkOrderDto>['command'],
    extra: (r: InputReader) => Omit<I, keyof OperationRef>,
    run: (ctx: HandlerContext, input: I, found: Awaited<ReturnType<typeof pick>>) => Promise<void>
  ): CommandHandlerRegistration<I, WorkOrderDto> => ({
    command,
    access: OPERATE,
    validate(input) {
      const r = new InputReader(input)
      const value = { ...readRef(r), operationId: r.text('operationId', { required: true, pattern: ID }) ?? '', ...readOperator(r), ...extra(r) } as I
      r.done()
      return value
    },
    async handle(input, ctx) {
      const found = await pick(input)
      await assertOperator(deps, input.operatorId)
      await run(ctx, input, found)
      return toWorkOrder(await writeWorkOrder(deps, ctx, found.wo, input.version, await begin(deps, ctx, found.wo)))
    },
  })

  const startOp = operation<OperationRef>(StartOperation, () => ({}), async (ctx, input, { op, all }) => {
    if (op.status === 'in_progress' || op.status === 'done') throw new DomainError(__('"{name}" operasyonu başlatılamaz (şu an: {status}).', { name: op.name, status: LABELS[op.status] }))
    await assertTurn(deps, op, all)
    const now = ctx.now().toISOString()
    await deps.t.woOperations.update({ id: op.id }, { status: 'in_progress', started_at: op.started_at ?? now, running_since: now, operator_user_id: ctx.principal?.userId ?? null, operator_id: input.operatorId ?? null })
  })

  const pauseOp = operation<OperationRef>(PauseOperation, () => ({}), async (ctx, _input, { op }) => {
    if (op.status !== 'in_progress') throw new DomainError(__('"{name}" operasyonu duraklatılamaz (şu an: {status}).', { name: op.name, status: LABELS[op.status] }))
    await deps.t.woOperations.update({ id: op.id }, { status: 'paused', duration_minutes: format(workedMinutes(op, ctx.now().toISOString()), MINUTES), running_since: null })
  })

  const finishOp = operation<OperationRef & { qtyDone?: string; qtyScrap?: string }>(
    FinishOperation,
    (r) => {
      const qtyDone = readQty(r, 'qtyDone')
      const qtyScrap = readQty(r, 'qtyScrap')
      return { ...(qtyDone !== undefined ? { qtyDone } : {}), ...(qtyScrap !== undefined ? { qtyScrap } : {}) }
    },
    async (ctx, input, { wo, op, all }) => {
      if (op.status !== 'in_progress' && op.status !== 'paused') throw new DomainError(__('"{name}" operasyonu bitirilemez (şu an: {status}).', { name: op.name, status: LABELS[op.status] }))
      await assertTurn(deps, op, all)
      const done = parse(input.qtyDone ?? wo.qty_planned, QTY)
      const scrap = parse(input.qtyScrap ?? '0', QTY)
      const { overTolerance } = await loadSettings(deps.t.settings)
      const limit = maxOutput(parse(wo.qty_planned, QTY), overTolerance)
      if (done > limit) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'qtyDone', message: __('en çok {limit} olabilir', { limit: show(limit) }) }])
      const product = await deps.products.find(wo.variant_id)
      if (product) await assertUnit(deps, product.uomCode, [{ path: 'qtyDone', qty: done }, { path: 'qtyScrap', qty: scrap }])
      await backflush(deps, ctx, wo, done + scrap, (m) => m.operation_no === op.sequence)
      await closeOperation(deps, ctx, wo, op, done, scrap, workedMinutes(op, ctx.now().toISOString()), input.operatorId ?? op.operator_id)
    }
  )

  const consumeMaterials: CommandHandlerRegistration<ConsumeWorkOrderMaterialsInput, WorkOrderDto> = {
    command: ConsumeWorkOrderMaterials,
    access: OPERATE,
    validate(input) {
      const r = new InputReader(input)
      const ref = readRef(r)
      const reason = r.text('reason', { max: 300 })
      const raw = (input as { lines?: unknown } | null)?.lines
      if (!Array.isArray(raw) || !raw.length) r.issues.push({ path: 'lines', message: __('en az bir malzemeye miktar girin') })
      const lines = (Array.isArray(raw) ? raw : []).map((x: unknown, i) => {
        const lr = new InputReader(x ?? {})
        const materialId = lr.text('materialId', { pattern: ID })
        const variantId = lr.text('variantId', { pattern: ID })
        if (!materialId && !variantId) lr.issues.push({ path: 'variantId', message: __('malzeme seçin') })
        const qty = readQty(lr, 'qty', true) ?? ''
        if (qty && Number(qty) === 0) lr.issues.push({ path: 'qty', message: __('sıfırdan büyük olmalı') })
        r.absorb(`lines.${i}`, lr)
        return { qty, ...(materialId ? { materialId } : {}), ...(variantId ? { variantId } : {}) }
      })
      r.done()
      return { ...ref, lines, ...(reason ? { reason } : {}) }
    },
    async handle(input, ctx) {
      const wo = await lock(deps, input)
      const rows = await materialsOf(deps, wo.id)
      const items = new Map<string, Consumption>()
      let sequence = rows.length
      const over: string[] = []
      for (const [i, line] of input.lines.entries()) {
        const qty = parse(line.qty, QTY)
        let row = line.materialId ? rows.find((m) => m.id === line.materialId) : rows.find((m) => m.variant_id === line.variantId)
        const product = await deps.products.find(row?.variant_id ?? line.variantId ?? '')
        if (!product || (line.materialId && !row)) throw new ValidationError(__('Geçersiz girdi'), [{ path: `lines.${i}.variantId`, message: __('malzeme bulunamadı') }])
        await assertUnit(deps, product.uomCode, [{ path: `lines.${i}.qty`, qty }])
        if (!row) {
          row = {
            id: ctx.newId(),
            company_id: ctx.companyId!,
            work_order_id: wo.id,
            sequence: ++sequence,
            variant_id: product.variantId,
            uom_code: product.uomCode,
            operation_no: null,
            is_stocked: product.type === 'stockable' ? 1 : 0,
            qty_required: format(0n, QTY),
            qty_reserved: format(0n, QTY),
            qty_consumed: format(0n, QTY),
            value_consumed: format(0n, VALUE),
            qty_shipping: format(0n, QTY),
            qty_at_vendor: format(0n, QTY),
          } satisfies WoMaterialRow
          rows.push(row)
          await deps.t.woMaterials.insert(row)
        }
        const total = (items.get(row.id)?.qty ?? 0n) + qty
        items.set(row.id, { row, qty: total })
        const excess = parse(row.qty_consumed, QTY) + total - parse(row.qty_required, QTY)
        if (excess > 0n) over.push(`${product.code} ${show(excess)} fazla`)
      }
      if (over.length && !input.reason)
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'reason', message: __('reçeteden fazla tüketim için gerekçe yazın ({over})', { over: over.join(', ') }) }])
      await consume(deps, ctx, wo, [...items.values()])
      if (over.length) await ctx.activity.note(RESOURCE, wo.id, sourceText('Fazla tüketim: {over}. Gerekçe: {reason}', { over: over.join(', '), reason: input.reason }))
      const after = await writeWorkOrder(deps, ctx, wo, input.version, await begin(deps, ctx, wo))
      return toWorkOrder((await isFinished(deps, after)) ? await finish(ctx, after) : after)
    },
  }

  const finish = async (ctx: HandlerContext, wo: WorkOrderRow, date?: string) =>
    writeWorkOrder(deps, ctx, wo, wo.version, { ...(await complete(deps, ctx, wo, date)), status: 'done' }, 'complete')

  const reportOutput: CommandHandlerRegistration<ReportProductionInput, WorkOrderDto> = {
    command: ReportProduction,
    access: OPERATE,
    validate(input) {
      const r = new InputReader(input)
      const ref = readRef(r)
      const qty = readQty(r, 'qty', true) ?? ''
      const scrap = readQty(r, 'scrap')
      if (!r.issues.length && Number(qty) + Number(scrap ?? 0) === 0) r.issues.push({ path: 'qty', message: __('üretilen miktar ya da fire girin') })
      const date = r.text('date', { pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') })
      const lotNo = r.text('lotNo', { max: 60 })?.trim()
      const serials = r.list('serials').map((x) => x.trim()).filter(Boolean)
      if (serials.length > MAX_SERIALS) r.issues.push({ path: 'serials', message: __('en çok {MAX_SERIALS} seri numarası girilir', { MAX_SERIALS }) })
      const note = r.text('note', { max: 300 })
      const operator = readOperator(r)
      r.done()
      return { ...ref, ...operator, qty, ...(scrap ? { scrap } : {}), ...(date ? { date } : {}), ...(lotNo ? { lotNo } : {}), ...(serials.length ? { serials } : {}), ...(note ? { note } : {}) }
    },
    async handle(input, ctx) {
      const wo = await lock(deps, input)
      await assertOperator(deps, input.operatorId)
      const qty = parse(input.qty, QTY)
      const scrap = parse(input.scrap ?? '0', QTY)
      const product = await deps.products.find(wo.variant_id)
      if (product) await assertUnit(deps, product.uomCode, [{ path: 'qty', qty }, { path: 'scrap', qty: scrap }])
      const date = input.date ?? localDate(ctx.now())
      if (date > localDate(ctx.now())) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'date', message: __('ileri tarihli bildirim yapılamaz') }])
      const change = await report(deps, ctx, wo, { qty, scrap, date, lotNo: input.lotNo ?? '', serials: input.serials ?? [], note: input.note ?? '', operatorId: input.operatorId ?? null })
      let after = await writeWorkOrder(deps, ctx, wo, input.version, { ...(await begin(deps, ctx, wo)), ...change })
      if (await isFinished(deps, after)) after = await finish(ctx, after, date)
      // Yarı mamul başka iş emrinin malzemesi olabilir.
      if (qty > 0n) await reserveWaiting(deps, ctx, wo.warehouse_id, [wo.variant_id], wo.id)
      return toWorkOrder(after)
    },
  }

  const reserveAgain: CommandHandlerRegistration<Ref, WorkOrderDto> = {
    command: ReserveWorkOrderMaterials,
    access: OPERATE,
    validate(input) {
      const r = new InputReader(input)
      const ref = readRef(r)
      r.done()
      return ref
    },
    async handle(input, ctx) {
      const wo = await lock(deps, input)
      if (!(await reserveMissing(deps, wo))) throw new DomainError(__('Depoda eksik malzemeler için kullanılabilir stok yok.'))
      return toWorkOrder(await writeWorkOrder(deps, ctx, wo, input.version, {}))
    },
  }

  return [startOp, pauseOp, finishOp, consumeMaterials, reportOutput, reserveAgain]
}
