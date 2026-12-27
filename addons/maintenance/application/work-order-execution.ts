/**
 * Bakım iş emrinin uygulaması (kural 3 ve 7, ADR-0026): kontrol cevapları, parça çıkışı ve iadesi, işçilik. Kayıtlar iş
 * emri sürerken girilir; toplamlar iş emrine hemen yazılır.
 */
import { AuthorizationError, ConflictError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  AddWorkOrderLabor,
  AddWorkOrderPart,
  CreateFollowUpWorkOrder,
  GetWorkOrderExecution,
  IssueWorkOrderPart,
  ListOutsideChoices,
  RemoveWorkOrderLabor,
  RemoveWorkOrderPart,
  ReturnWorkOrderPart,
  SaveWorkOrderChecks,
  type OutsideChoicesDto,
  type OutsideSource,
  type WorkOrderDto,
  type WorkOrderExecutionDto,
  type WorkOrderPriority,
} from '../contracts/index.ts'
import { format, parse, QTY, sum, VALUE } from '../domain/decimal.ts'
import { checkResult, laborCost, lineCost, returnedValue, unitCostOf } from '../domain/work.ts'
import { READ_ALL_ORDERS, visibleWorkOrder } from './access.ts'
import { OPEN, RUNNING } from './equipment-status.ts'
import type { Choice, MaintenanceDeps, PartStock } from './deps.ts'
import type { WorkOrderPartRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { toCheck } from './work-order-check.ts'
import { noteOrigin, openWorkOrder } from './work-order-open.ts'
import { RESOURCE, toWorkOrder, type WorkOrderRow } from './work-order-row.ts'

const READ = { permission: 'maintenance.work-order.read' } as const
const EXECUTE = { permission: 'maintenance.work-order.execute' } as const
const DECIMAL = /^\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const invalid = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])

const orderId = (r: InputReader) => r.text('id', { required: true, pattern: ID }) ?? ''
function decimal(r: InputReader, name: string, min: string): string {
  const value = r.text(name, { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.')
  r.range(name, value, { min })
  return value ?? '0'
}

async function readable(deps: MaintenanceDeps, ctx: Pick<HandlerContext, 'principal' | 'can'>, id: string): Promise<WorkOrderRow> {
  const row = await deps.t.workOrders.findOne({ id })
  if (!row || !(await visibleWorkOrder(ctx, deps.t))(row)) throw new NotFoundError(__('Bakım iş emri bulunamadı.'))
  return row
}
/** Kayıt girilecek iş emri kilitlenir; bitmiş ya da başlamamış işe kayıt girilmez. */
async function working(deps: MaintenanceDeps, ctx: HandlerContext, id: string, states: readonly string[] = RUNNING): Promise<WorkOrderRow> {
  await readable(deps, ctx, id)
  const row = (await deps.t.workOrders.lockForUpdate({ id }))!
  if (!states.includes(row.status)) throw new ConflictError(RUNNING.includes(row.status) || states === OPEN ? __('İş emri kapalı; kayıt girilemez.') : __('Kayıt girmek için iş emrini başlatın.'))
  return row
}
async function partOf(deps: MaintenanceDeps, order: WorkOrderRow, partId: string): Promise<WorkOrderPartRow> {
  const part = await deps.t.workOrderParts.findOne({ id: partId, work_order_id: order.id })
  if (!part) throw new NotFoundError(__('Parça bulunamadı.'))
  return part
}
function stockOf(deps: MaintenanceDeps): PartStock {
  const stock = deps.s.stock()
  if (!stock) throw new ConflictError(__('Stok modülü kurulu değil; parçayı adıyla ekleyin.'))
  return stock
}

async function writePartsCost(deps: MaintenanceDeps, order: WorkOrderRow) {
  const parts = await deps.t.workOrderParts.find({ work_order_id: order.id })
  await deps.t.workOrders.update({ id: order.id }, { parts_cost: format(sum(parts.map((p) => p.value), VALUE), VALUE, true) })
}
async function writeLabor(deps: MaintenanceDeps, order: WorkOrderRow) {
  const rows = await deps.t.workOrderLabor.find({ work_order_id: order.id })
  await deps.t.workOrders.update(
    { id: order.id },
    { labor_minutes: rows.reduce((n, r) => n + r.minutes, 0), labor_cost: format(sum(rows.map((r) => r.cost), VALUE), VALUE, true) }
  )
}

export function executionQueryHandlers(deps: MaintenanceDeps) {
  const { t, s } = deps
  const execution: QueryHandlerRegistration<{ id: string }, WorkOrderExecutionDto> = {
    query: GetWorkOrderExecution,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = orderId(r)
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      await readable(deps, ctx, id)
      const [checks, parts, labor, followUps, names] = await Promise.all([
        t.workOrderChecks.find({ work_order_id: id }, { orderBy: [['sequence', 'asc']] }),
        t.workOrderParts.find({ work_order_id: id }, { orderBy: [['sequence', 'asc']] }),
        t.workOrderLabor.find({ work_order_id: id }, { orderBy: [['worked_on', 'asc'], ['created_at', 'asc']] }),
        t.workOrders.find({ source_id: id }),
        s.colleagues(),
      ])
      const followUp = followUps.find((w) => w.status !== 'cancelled')
      return {
        checks: checks.map((c) => ({ id: c.id, sequence: c.sequence, question: c.question, unit: c.unit, note: c.note, ...toCheck(c), result: checkResult(toCheck(c)) })),
        parts: parts.map((p) => ({
          id: p.id,
          variantId: p.variant_id,
          partName: p.part_name,
          plannedQty: p.planned_qty,
          issuedQty: p.issued_qty,
          value: p.value,
          warehouseId: p.warehouse_id,
          transferNo: p.transfer_no,
        })),
        labor: labor.map((l) => ({ id: l.id, userId: l.user_id, userName: names.get(l.user_id) ?? '', workedOn: l.worked_on, minutes: l.minutes, cost: l.cost, note: l.note })),
        followUp: followUp ? { id: followUp.id, number: followUp.number } : null,
      }
    },
  }

  const outside: QueryHandlerRegistration<{ source: OutsideSource }, OutsideChoicesDto> = {
    query: ListOutsideChoices,
    access: { permission: 'maintenance.equipment.read' },
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(product|warehouse|workcenter|asset)$/ }) ?? ''
      r.done()
      return { source: source as OutsideSource }
    },
    async handle({ source }) {
      const load: (() => Promise<Choice[]>) | undefined = {
        product: () => s.stock()?.products,
        warehouse: () => s.stock()?.warehouses,
        workcenter: () => s.workcenters()?.list,
        asset: () => s.assets()?.list,
      }[source]()
      if (!load) return { installed: false, options: [] }
      try {
        return { installed: true, options: await load() }
      } catch (error) {
        // O modülü görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır.
        if (error instanceof AuthorizationError) return { installed: true, options: [] }
        throw error
      }
    },
  }
  return [execution, outside]
}

export function executionCommandHandlers(deps: MaintenanceDeps) {
  const { t } = deps

  const checks: CommandHandlerRegistration<{ id: string; answers: ReadonlyArray<{ readonly checkId: string; readonly answer: string; readonly note?: string }> }, void> = {
    command: SaveWorkOrderChecks,
    access: EXECUTE,
    validate(input) {
      const r = new InputReader(input)
      const id = orderId(r)
      const raw = (input as { answers?: unknown } | null)?.answers
      if (!Array.isArray(raw)) r.issues.push({ path: 'answers', message: __('cevap listesi olmalı') })
      const answers = (Array.isArray(raw) ? raw : []).map((item: unknown, i) => {
        const a = new InputReader(item)
        const checkId = a.text('checkId', { required: true, pattern: ID }) ?? ''
        const answer = a.text('answer', { max: 500 }) ?? ''
        const note = a.text('note', { max: 500 })
        r.absorb(`answers.${i}`, a)
        return { checkId, answer, ...(note !== undefined ? { note } : {}) }
      })
      r.done()
      return { id, answers }
    },
    async handle({ id, answers }, ctx) {
      const order = await working(deps, ctx, id)
      const rows = new Map((await t.workOrderChecks.find({ work_order_id: order.id })).map((c) => [c.id, c]))
      const now = ctx.now().toISOString()
      for (const given of answers) {
        const row = rows.get(given.checkId)
        if (!row) throw new NotFoundError(__('Kontrol maddesi bulunamadı.'))
        const answer = row.kind === 'measure' ? given.answer.replace(',', '.') : given.answer
        if (answer && row.kind === 'yes_no' && answer !== 'yes' && answer !== 'no') throw invalid(`checks.${row.id}`, __('uygun ya da uygun değil seçin'))
        if (answer && row.kind === 'measure' && !/^-?\d{1,13}(\.\d{1,4})?$/.test(answer)) throw invalid(`checks.${row.id}`, __('"{question}": ölçüm sayı olmalı', { question: row.question }))
        const note = given.note ?? row.note
        if (answer === row.answer && note === row.note) continue
        await t.workOrderChecks.update({ id: row.id }, { answer, note, answered_by: answer ? (ctx.principal?.userId ?? null) : null, answered_at: answer ? now : null })
      }
      ctx.audit.resource(RESOURCE, order.id)
    },
  }

  const addPart: CommandHandlerRegistration<{ id: string; variantId?: string; partName?: string; qty: string }, { readonly partId: string }> = {
    command: AddWorkOrderPart,
    access: EXECUTE,
    validate(input) {
      const r = new InputReader(input)
      const id = orderId(r)
      const variantId = r.text('variantId', { pattern: ID })
      const partName = r.text('partName', { max: 200 })
      if (!variantId && !partName) r.issues.push({ path: 'partName', message: __('stok ürünü seçin ya da parçanın adını yazın') })
      const qty = decimal(r, 'qty', '0.0001')
      r.done()
      return { id, qty, ...(variantId ? { variantId } : {}), ...(partName ? { partName } : {}) }
    },
    async handle(input, ctx) {
      const order = await working(deps, ctx, input.id, OPEN)
      let name = input.partName ?? ''
      if (input.variantId) {
        const product = (await stockOf(deps).products()).find((p) => p.value === input.variantId)
        if (!product) throw invalid('variantId', __('kayıt bulunamadı'))
        name ||= product.label
      }
      const partId = ctx.newId()
      const last = (await t.workOrderParts.find({ work_order_id: order.id }, { orderBy: [['sequence', 'desc']], limit: 1 }))[0]?.sequence ?? 0
      await t.workOrderParts.insert({
        id: partId,
        company_id: ctx.companyId!,
        work_order_id: order.id,
        sequence: last + 1,
        variant_id: input.variantId ?? '',
        part_name: name.slice(0, 200),
        planned_qty: input.qty,
        issued_qty: '0',
        value: '0.00',
        warehouse_id: '',
        transfer_no: '',
      })
      ctx.audit.resource(RESOURCE, order.id)
      return { partId }
    },
  }

  const partRef = (r: InputReader) => ({ id: orderId(r), partId: r.text('partId', { required: true, pattern: ID }) ?? '' })

  const removePart: CommandHandlerRegistration<{ id: string; partId: string }, void> = {
    command: RemoveWorkOrderPart,
    access: EXECUTE,
    validate(input) {
      const r = new InputReader(input)
      const value = partRef(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      const order = await working(deps, ctx, input.id, OPEN)
      const part = await partOf(deps, order, input.partId)
      if (parse(part.issued_qty, QTY) > 0n) throw new ConflictError(__('Kullanılmış parça silinemez; önce iade edin.'))
      await t.workOrderParts.delete({ id: part.id })
      ctx.audit.resource(RESOURCE, order.id)
    },
  }

  const issue: CommandHandlerRegistration<{ id: string; partId: string; qty: string; warehouseId?: string; unitCost?: string }, void> = {
    command: IssueWorkOrderPart,
    access: EXECUTE,
    validate(input) {
      const r = new InputReader(input)
      const ref = partRef(r)
      const qty = decimal(r, 'qty', '0.0001')
      const warehouseId = r.text('warehouseId', { pattern: ID })
      const unitCost = r.has('unitCost') && r.text('unitCost') ? decimal(r, 'unitCost', '0') : undefined
      r.done()
      return { ...ref, qty, ...(warehouseId ? { warehouseId } : {}), ...(unitCost ? { unitCost } : {}) }
    },
    async handle(input, ctx) {
      const order = await working(deps, ctx, input.id)
      const part = await partOf(deps, order, input.partId)
      let [value, transferNo] = [lineCost(input.qty, input.unitCost ?? '0'), part.transfer_no]
      if (part.variant_id) {
        const stock = stockOf(deps)
        if (!input.warehouseId) throw invalid('warehouseId', __('parçanın çıkacağı depoyu seçin'))
        // İade, parçanın çıktığı depoya döner; tek satırda iki depo karışmaz.
        if (part.warehouse_id && part.warehouse_id !== input.warehouseId && parse(part.issued_qty, QTY) > 0n) throw invalid('warehouseId', __('bu parça başka depodan kullanıldı; yeni satır ekleyin'))
        const done = await stock.issue(order, { partId: part.id, variantId: part.variant_id, warehouseId: input.warehouseId, date: localDate(ctx.now()), qty: input.qty })
        value = done.value
        transferNo = done.transferNo
      }
      await t.workOrderParts.update(
        { id: part.id },
        {
          issued_qty: format(parse(part.issued_qty, QTY) + parse(input.qty, QTY), QTY),
          value: format(parse(part.value, VALUE) + parse(value, VALUE), VALUE, true),
          warehouse_id: input.warehouseId ?? part.warehouse_id,
          transfer_no: transferNo,
        }
      )
      await writePartsCost(deps, order)
      ctx.audit.resource(RESOURCE, order.id)
    },
  }

  const takeBack: CommandHandlerRegistration<{ id: string; partId: string; qty: string; lot?: string }, void> = {
    command: ReturnWorkOrderPart,
    access: EXECUTE,
    validate(input) {
      const r = new InputReader(input)
      const ref = partRef(r)
      const qty = decimal(r, 'qty', '0.0001')
      const lot = r.text('lot', { max: 60 })
      r.done()
      return { ...ref, qty, ...(lot ? { lot } : {}) }
    },
    async handle(input, ctx) {
      const order = await working(deps, ctx, input.id)
      const part = await partOf(deps, order, input.partId)
      if (parse(input.qty, QTY) > parse(part.issued_qty, QTY)) throw invalid('qty', __('en çok kullanılan miktar ({issued_qty}) iade edilir', { issued_qty: part.issued_qty }))
      const value = returnedValue(part.value, part.issued_qty, input.qty)
      let transferNo = part.transfer_no
      if (part.variant_id)
        transferNo = (
          await stockOf(deps).takeBack(order, {
            partId: part.id,
            variantId: part.variant_id,
            warehouseId: part.warehouse_id,
            date: localDate(ctx.now()),
            qty: input.qty,
            unitCost: unitCostOf(value, input.qty),
            ...(input.lot ? { lot: input.lot } : {}),
          })
        ).transferNo
      await t.workOrderParts.update(
        { id: part.id },
        { issued_qty: format(parse(part.issued_qty, QTY) - parse(input.qty, QTY), QTY), value: format(parse(part.value, VALUE) - parse(value, VALUE), VALUE, true), transfer_no: transferNo }
      )
      await writePartsCost(deps, order)
      ctx.audit.resource(RESOURCE, order.id)
    },
  }

  const addLabor: CommandHandlerRegistration<{ id: string; userId?: string; workedOn: string; minutes: number; note?: string }, void> = {
    command: AddWorkOrderLabor,
    access: EXECUTE,
    validate(input) {
      const r = new InputReader(input)
      const id = orderId(r)
      const userId = r.text('userId', { pattern: ID })
      const workedOn = r.text('workedOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) ?? ''
      const minutes = r.int('minutes', { required: true, min: 1, max: 1440 }) ?? 0
      const note = r.text('note', { max: 200 })
      r.done()
      return { id, workedOn, minutes, ...(userId ? { userId } : {}), ...(note ? { note } : {}) }
    },
    async handle(input, ctx) {
      const order = await working(deps, ctx, input.id)
      if (input.workedOn > localDate(ctx.now())) throw invalid('workedOn', __('ileri tarihli işçilik girilemez'))
      const me = ctx.principal?.userId
      const userId = input.userId ?? me
      if (!userId) throw invalid('userId', __('kişi seçin'))
      if (userId !== me) {
        if (!(await ctx.can(READ_ALL_ORDERS))) throw invalid('userId', __('başkasının işçiliği için tümünü görme izni gerekir'))
        if (!(await deps.s.colleagues()).has(userId)) throw invalid('userId', __('kayıt bulunamadı'))
      }
      const { hourlyCost } = await loadSettings(t.settings)
      await t.workOrderLabor.insert({
        id: ctx.newId(),
        company_id: ctx.companyId!,
        work_order_id: order.id,
        user_id: userId,
        worked_on: input.workedOn,
        minutes: input.minutes,
        hourly_cost: hourlyCost,
        cost: laborCost(input.minutes, hourlyCost),
        note: input.note ?? '',
        created_at: ctx.now().toISOString(),
      })
      await writeLabor(deps, order)
      ctx.audit.resource(RESOURCE, order.id)
    },
  }

  const removeLabor: CommandHandlerRegistration<{ id: string; laborId: string }, void> = {
    command: RemoveWorkOrderLabor,
    access: EXECUTE,
    validate(input) {
      const r = new InputReader(input)
      const value = { id: orderId(r), laborId: r.text('laborId', { required: true, pattern: ID }) ?? '' }
      r.done()
      return value
    },
    async handle(input, ctx) {
      const order = await working(deps, ctx, input.id)
      const row = await t.workOrderLabor.findOne({ id: input.laborId, work_order_id: order.id })
      if (!row) throw new NotFoundError(__('İşçilik kaydı bulunamadı.'))
      if (row.user_id !== ctx.principal?.userId && !(await ctx.can(READ_ALL_ORDERS))) throw new ConflictError(__('Başkasının işçilik kaydı silinemez.'))
      await t.workOrderLabor.delete({ id: row.id })
      await writeLabor(deps, order)
      ctx.audit.resource(RESOURCE, order.id)
    },
  }

  const followUp: CommandHandlerRegistration<{ id: string }, WorkOrderDto> = {
    command: CreateFollowUpWorkOrder,
    access: { permission: 'maintenance.work-order.create' },
    validate(input) {
      const r = new InputReader(input)
      const id = orderId(r)
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      const source = await working(deps, ctx, id, [...RUNNING, 'done', 'verified'])
      const failed = (await t.workOrderChecks.find({ work_order_id: id }, { orderBy: [['sequence', 'asc']] })).filter((c) => checkResult(toCheck(c)) === 'failed')
      if (!failed.length) throw new ConflictError(__('Uygun olmayan kontrol maddesi yok.'))
      if ((await t.workOrders.find({ source_id: id })).some((w) => w.status !== 'cancelled')) throw new ConflictError(__('Bu iş emrinin bulguları için iş emri zaten açılmış.'))
      const lines = failed.map((c) => [`- ${c.question}`, c.kind === 'measure' ? sourceText('{answer} {unit} (sınır {min_value} - {max_value})', { answer: c.answer, unit: c.unit, min_value: c.min_value ?? '…', max_value: c.max_value ?? '…' }) : '', c.note].filter(Boolean).join(': '))
      const order = await openWorkOrder(deps, ctx, {
        subject: sourceText('Bulgu: {subject}', { subject: source.subject }),
        equipmentId: source.equipment_id,
        type: 'corrective',
        priority: source.priority as WorkOrderPriority,
        teamId: source.team_id,
        technicianId: source.technician_id,
        plannedStart: localDate(ctx.now()),
        description: lines.join('\n'),
        sourceId: source.id,
      })
      await noteOrigin(ctx, order, __('{number} numaralı iş emrinin kontrol bulgularından açıldı.', { number: source.number }))
      ctx.audit.resource(RESOURCE, order.id)
      return toWorkOrder(order)
    },
  }

  return [checks, addPart, removePart, issue, takeBack, addLabor, removeLabor, followUp]
}
