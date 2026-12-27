/** Planlama önerisinin kabulü ve yok sayılması: iş emri açar, ikmal önerisi yayımlar ya da açık iş emrini değiştirir. */
import { ConcurrencyError, DomainError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { AcceptMrpSuggestion, AcceptMrpSuggestions, IgnoreMrpSuggestions, ReopenMrpSuggestion, type MrpSuggestionDto } from '../contracts/index.ts'
import { QTY, format, isDecimal, parse } from '../domain/decimal.ts'
import { fromDay, toDay } from '../domain/mrp.ts'
import { RUN_RESOURCE } from './mrp.ts'
import { WORK_ORDER } from './mrp-data.ts'
import { toSuggestion, type MrpSuggestionRow } from './mrp-rows.ts'
import type { ProductionDeps } from './ports.ts'
import { moveWorkOrder, openWorkOrder, writeWorkOrder } from './work-order.ts'

const ACCEPT = { permission: 'manufacturing.mrp.accept' } as const
const RESOURCE = 'manufacturing.mrp-suggestion'
const DATE = /^\d{4}-\d{2}-\d{2}$/
const MAX_IDS = 500

interface Edit {
  readonly qty?: string
  readonly startDate?: string
  readonly dueDate?: string
}
type Result = Pick<MrpSuggestionRow, 'result_type' | 'result_id' | 'result_no'>

async function lock(deps: ProductionDeps, id: string): Promise<MrpSuggestionRow> {
  const row = await deps.t.mrpSuggestions.lockForUpdate({ id })
  if (!row) throw new NotFoundError(__('Öneri bulunamadı; planlama yeniden çalıştırılmış olabilir, listeyi yenileyin.'))
  return row
}
const assertNew = (row: MrpSuggestionRow) => {
  if (row.status !== 'new') throw new DomainError(__('Bu öneri zaten işlenmiş.'))
}

/** İş emrinin tarihini, miktarını ya da durumunu önerildiği gibi değiştirir. */
async function changeWorkOrder(deps: ProductionDeps, ctx: HandlerContext, s: MrpSuggestionRow): Promise<Result> {
  const wo = await deps.t.workOrders.lockForUpdate({ id: s.order_id })
  if (!wo || wo.status === 'done' || wo.status === 'cancelled') throw new DomainError(__('{order_no} artık açık değil; planlamayı yeniden çalıştırın.', { order_no: s.order_no }))
  const note = (text: string) => ctx.activity.note(WORK_ORDER, wo.id, sourceText('{run_no} planlama önerisiyle {text}.', { run_no: s.run_no, text }))
  if (s.kind === 'cancel') {
    await moveWorkOrder(deps, ctx, wo, 'cancel')
    await note('iptal edildi')
  } else if (s.kind === 'decrease') {
    if (wo.status !== 'planned') throw new DomainError(__('{number} serbest bırakılmış; miktarı değiştirilemez.', { number: wo.number }))
    await writeWorkOrder(deps, ctx, wo, wo.version, { qty_planned: s.qty })
    await note(sourceText('miktarı azaltıldı'))
  } else {
    await writeWorkOrder(deps, ctx, wo, wo.version, { planned_start: s.start_date, planned_end: s.due_date })
    await note(s.kind === 'advance' ? sourceText('öne alındı') : sourceText('ertelendi'))
  }
  return { result_type: WORK_ORDER, result_id: wo.id, result_no: wo.number }
}

async function carryOut(deps: ProductionDeps, ctx: HandlerContext, s: MrpSuggestionRow): Promise<Result> {
  if (s.kind === 'produce') {
    const wo = await openWorkOrder(
      deps,
      ctx,
      { variantId: s.variant_id, qtyPlanned: s.qty, warehouseId: s.warehouse_id, plannedStart: s.start_date, plannedEnd: s.due_date },
      { source: 'mrp', sourceId: s.id, sourceLineId: '', sourceNo: s.run_no }
    )
    await ctx.activity.note(WORK_ORDER, wo.id, sourceText('{run_no} planlama önerisinden açıldı.', { run_no: s.run_no }))
    return { result_type: WORK_ORDER, result_id: wo.id, result_no: wo.number }
  }
  if (s.kind === 'buy') {
    await deps.stock.replenish({ type: RUN_RESOURCE, id: s.run_id, no: s.run_no }, s.warehouse_id, { variantId: s.variant_id, qty: s.qty, neededBy: s.due_date })
    return { result_type: 'stock.reorder', result_id: '', result_no: '' }
  }
  if (s.order_type === WORK_ORDER) return changeWorkOrder(deps, ctx, s)
  // Satın alma belgesi tedarikçiyle konuşularak değişir; kabul "yapıldı" demektir.
  return { result_type: s.order_type, result_id: s.order_id, result_no: s.order_no }
}

async function accept(deps: ProductionDeps, ctx: HandlerContext, before: MrpSuggestionRow, edit: Edit = {}): Promise<MrpSuggestionRow> {
  assertNew(before)
  const today = localDate(ctx.now())
  const later = (a: string, b: string) => (a > b ? a : b)
  const due = later(edit.dueDate ?? before.due_date, today)
  // Yalnızca bitiş değiştiyse üretim süresi korunur; dün kabul edilmeyen öneri bugünden başlar.
  const shifted = edit.dueDate ? fromDay(toDay(edit.dueDate) - (toDay(before.due_date) - toDay(before.start_date))) : before.start_date
  const start = later(edit.startDate ?? shifted, today)
  if (edit.startDate && start > due) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'dueDate', message: __('başlangıçtan önce olamaz') }])
  const now = ctx.now().toISOString()
  const next: MrpSuggestionRow = {
    ...before,
    qty: edit.qty ? format(parse(edit.qty, QTY), QTY) : before.qty,
    start_date: start > due ? due : start,
    due_date: due,
    status: 'accepted',
    decided_by: ctx.principal?.userId ?? null,
    decided_at: now,
    updated_at: now,
  }
  const after = { ...next, ...(await carryOut(deps, ctx, next)) }
  const { id, company_id: _company, version: _version, ...patch } = after
  const version = await deps.t.mrpSuggestions.updateVersioned({ id }, before.version, patch)
  return { ...after, version }
}

function readIds(input: unknown): { ids: readonly string[] } {
  const r = new InputReader(input)
  const ids = [...new Set(r.list('ids', { max: MAX_IDS }))]
  if (!ids.length) r.issues.push({ path: 'ids', message: __('en az bir öneri seçin') })
  r.done()
  return { ids }
}

export function mrpSuggestionCommandHandlers(deps: ProductionDeps) {
  const one: CommandHandlerRegistration<{ id: string; version: number } & Edit, MrpSuggestionDto> = {
    command: AcceptMrpSuggestion,
    access: ACCEPT,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const qty = r.text('qty', { max: 20 })?.replace(',', '.') || undefined
      if (qty && (!isDecimal(qty, QTY) || parse(qty, QTY) <= 0n)) r.issues.push({ path: 'qty', message: __('sıfırdan büyük, en çok 3 ondalık') })
      const startDate = r.text('startDate', { pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
      const dueDate = r.text('dueDate', { pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
      r.done()
      return { id, version, ...(qty ? { qty } : {}), ...(startDate ? { startDate } : {}), ...(dueDate ? { dueDate } : {}) }
    },
    async handle({ id, version, ...edit }, ctx) {
      const row = await lock(deps, id)
      if (row.version !== version) throw new ConcurrencyError(__('Öneri siz çalışırken değişti; sayfayı yenileyin.'))
      if (Object.keys(edit).length && row.kind !== 'produce' && row.kind !== 'buy') throw new DomainError(__('Açık belge için öneri olduğu gibi kabul edilir.'))
      const after = await accept(deps, ctx, row, edit)
      ctx.audit.resource(RESOURCE, id)
      return toSuggestion(after)
    },
  }
  const many: CommandHandlerRegistration<{ ids: readonly string[] }, { readonly accepted: number }> = {
    command: AcceptMrpSuggestions,
    access: ACCEPT,
    validate: readIds,
    async handle({ ids }, ctx) {
      for (const id of ids) {
        const row = await lock(deps, id)
        try {
          await accept(deps, ctx, row)
        } catch (error) {
          if (!(error instanceof ValidationError || error instanceof DomainError)) throw error
          const product = await deps.products.find(row.variant_id)
          const reason = error instanceof ValidationError && error.issues.length ? error.issues.map((i) => i.message).join('; ') : error.message
          throw new ValidationError(__('{code} kabul edilemedi, hiçbir öneri işlenmedi: {reason}', { code: product?.code ?? __('Öneri'), reason }), [])
        }
        ctx.audit.resource(RESOURCE, id)
      }
      return { accepted: ids.length }
    },
  }
  const decide = async (ctx: HandlerContext, row: MrpSuggestionRow, status: 'new' | 'ignored'): Promise<MrpSuggestionRow> => {
    const now = ctx.now().toISOString()
    const patch = { status, decided_by: status === 'new' ? null : (ctx.principal?.userId ?? null), decided_at: status === 'new' ? null : now, updated_at: now }
    const version = await deps.t.mrpSuggestions.updateVersioned({ id: row.id }, row.version, patch)
    ctx.audit.resource(RESOURCE, row.id)
    return { ...row, ...patch, version }
  }
  const ignore: CommandHandlerRegistration<{ ids: readonly string[] }, { readonly ignored: number }> = {
    command: IgnoreMrpSuggestions,
    access: ACCEPT,
    validate: readIds,
    async handle({ ids }, ctx) {
      for (const id of ids) {
        const row = await lock(deps, id)
        assertNew(row)
        await decide(ctx, row, 'ignored')
      }
      return { ignored: ids.length }
    },
  }
  const reopen: CommandHandlerRegistration<{ id: string }, MrpSuggestionDto> = {
    command: ReopenMrpSuggestion,
    access: ACCEPT,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      const row = await lock(deps, id)
      if (row.status !== 'ignored') throw new DomainError(__('Yalnızca yok sayılan öneri yeniden açılır.'))
      return toSuggestion(await decide(ctx, row, 'new'))
    },
  }
  return [one, many, ignore, reopen]
}
