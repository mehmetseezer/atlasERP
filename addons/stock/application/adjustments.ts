/**
 * Fire ve düzeltme fişi (ADR-0079). Onaya gönderilince mal fişe ayrılır ve satılamaz; başka emre ayrılmışsa o emir başka
 * raftan mal arar. Onayda hareket yazılır: kırık, süresi geçmiş ve numune fireye, kayıp ve bulunan sayım farkına gider.
 */
import { AuthorizationError, ConflictError, NotFoundError, ValidationError, __, sourceText, translated } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  ADJUSTMENT_REASONS,
  ApproveAdjustment,
  CancelAdjustment,
  CreateAdjustment,
  GetAdjustment,
  ListAdjustments,
  ReturnAdjustment,
  SubmitAdjustment,
  UpdateAdjustment,
  ValuationPostedV1,
  type AdjustmentDto,
  type AdjustmentInput,
  type AdjustmentLineInput,
  type AdjustmentReason,
  type AdjustmentStatus,
  type AdjustmentSummaryDto,
} from '../contracts/index.ts'
import { QTY, VALUE, format, isDecimal, parse, valueOf } from '../domain/decimal.ts'
import { alertRecipients } from './alerts.ts'
import { ADJUSTMENT, ADJUSTMENT_RESOURCE, SEQUENCES, TRANSFER_RESOURCE, type StockDeps } from './deps.ts'
import { currentCost, isStock, lotFor, postMove, type PostedMove } from './moves.ts'
import { release, reserveQuant } from './reservations.ts'
import type { AdjustmentLineRow, AdjustmentRow, LocationRow, QuantRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { isPicked, isStaged } from './staging.ts'
import { inTransit, locationMap } from './stock-queries.ts'
import { promoteWaiting, reserveLines, setStatus as setTransferStatus } from './transfers.ts'

type Ctx = HandlerContext
const DATE = /^\d{4}-\d{2}-\d{2}$/
const STATUSES: readonly AdjustmentStatus[] = ['draft', 'submitted', 'done', 'cancelled']
const STATUS_LABEL: Record<AdjustmentStatus, string> = translated({ draft: 'taslak', submitted: 'onay bekliyor', done: 'onaylandı', cancelled: 'iptal' })
const invalid = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])

async function load(deps: StockDeps, id: string): Promise<AdjustmentRow> {
  const a = await deps.t.adjustments.lockForUpdate({ id })
  if (!a) throw new NotFoundError(__('Düzeltme fişi bulunamadı.'))
  return a
}
const linesOf = (deps: StockDeps, id: string) => deps.t.adjustmentLines.find({ adjustment_id: id }, { orderBy: [['sequence', 'asc']] })

function assertStatus(a: AdjustmentRow, allowed: readonly AdjustmentStatus[]) {
  if (!allowed.includes(a.status)) throw new ConflictError(__('{number} {status} durumunda; bu işlem yapılamaz.', { number: a.number, status: STATUS_LABEL[a.status] }))
}

const summary = (a: AdjustmentRow, lines: readonly AdjustmentLineRow[]): AdjustmentSummaryDto => ({
  id: a.id,
  number: a.number,
  warehouseId: a.warehouse_id,
  reason: a.reason,
  date: a.date,
  status: a.status,
  lineCount: lines.length,
  value: format(lines.reduce((sum, l) => sum + parse(l.value, VALUE), 0n), VALUE),
  createdBy: a.created_by,
})

async function toDto(deps: StockDeps, a: AdjustmentRow): Promise<AdjustmentDto> {
  const all = await locationMap(deps)
  const rows = await linesOf(deps, a.id)
  const lines = []
  for (const l of rows) {
    const p = await deps.catalog.product(l.variant_id)
    lines.push({
      id: l.id,
      sequence: l.sequence,
      variantId: l.variant_id,
      variantCode: p?.code ?? '?',
      variantName: p?.name ?? __('Bilinmeyen ürün'),
      uomCode: p?.uomCode ?? '',
      locationId: l.location_id,
      locationPath: all.get(l.location_id)?.path ?? '',
      lotCode: l.lot_id ? ((await deps.t.lots.findOne({ id: l.lot_id }))?.code ?? null) : null,
      ownerId: l.owner_id,
      qty: l.qty,
      value: l.value,
    })
  }
  return { ...summary(a, rows), notes: a.notes, returnNote: a.return_note, approvedBy: a.approved_by, doneAt: a.done_at, version: a.version, lines }
}

function readLines(r: InputReader, input: unknown): AdjustmentLineInput[] {
  const raw = (input as { lines?: unknown } | null)?.lines
  if (!Array.isArray(raw)) {
    r.issues.push({ path: 'lines', message: __('dizi olmalı') })
    return []
  }
  if (raw.length > 200) r.issues.push({ path: 'lines', message: __('en çok 200 satır') })
  return raw.map((x, i) => {
    const lr = new InputReader(x ?? {})
    const variantId = lr.text('variantId', { required: true, pattern: ID }) ?? ''
    const locationId = lr.text('locationId', { required: true, pattern: ID }) ?? ''
    const lotCode = lr.text('lotCode', { max: 60 })?.trim()
    const ownerId = lr.text('ownerId', { pattern: ID })
    const qty = lr.text('qty', { required: true }) ?? ''
    if (qty && (!isDecimal(qty, QTY) || parse(qty, QTY) <= 0n)) lr.issues.push({ path: 'qty', message: __('sıfırdan büyük, en çok 3 ondalık') })
    for (const issue of lr.issues) r.issues.push({ path: `lines.${i}.${issue.path}`, message: issue.message })
    return { variantId, locationId, qty, ...(lotCode ? { lotCode } : {}), ...(ownerId ? { ownerId } : {}) }
  })
}

const readRest = (r: InputReader, input: unknown) => {
  const date = r.text('date', { required: true, pattern: DATE }) ?? ''
  const notes = r.text('notes', { max: 2000 })
  return { date, ...(notes ? { notes } : {}), lines: readLines(r, input) }
}

async function writeLines(deps: StockDeps, ctx: Ctx, a: AdjustmentRow, lines: readonly AdjustmentLineInput[]) {
  const all = await locationMap(deps)
  const rows: AdjustmentLineRow[] = []
  const seen = new Set<string>()
  for (const [i, l] of lines.entries()) {
    const at = (field: string, message: string) => invalid(`lines.${i}.${field}`, message)
    const p = await deps.catalog.product(l.variantId)
    if (!p || p.type !== 'stockable') throw at('variantId', __('stoklu ürün seçin'))
    const location = all.get(l.locationId)
    if (!location || !isStock(location) || location.warehouse_id !== a.warehouse_id || inTransit(location)) throw at('locationId', __('bu deponun lokasyonu olmalı'))
    if (p.tracking !== 'none' && !l.lotCode) throw at('lotCode', __('{code} lot/seri takipli; lot/seri numarası girin', { code: p.code }))
    if (p.tracking === 'serial' && parse(l.qty, QTY) !== 1000n) throw at('qty', __('seri numarası başına en çok 1'))
    const found = l.lotCode && p.tracking !== 'none' ? await deps.t.lots.findOne({ variant_id: l.variantId, code: l.lotCode }) : undefined
    if (p.tracking !== 'none' && !found && a.reason !== 'found') throw at('lotCode', __('{code}: {code2} lotu/serisi stokta yok.', { code: p.code, code2: l.lotCode! }))
    const lot = p.tracking === 'none' ? null : (found ?? (await lotFor(deps, ctx, l.variantId, l.lotCode!, p.tracking === 'serial')))
    const key = `${l.variantId}|${l.locationId}|${lot?.id ?? ''}|${l.ownerId ?? ''}`
    if (seen.has(key)) throw at('variantId', __('aynı ürün, raf ve lot iki kez yazıldı; tek satırda toplayın'))
    seen.add(key)
    rows.push({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      adjustment_id: a.id,
      sequence: i + 1,
      variant_id: l.variantId,
      location_id: l.locationId,
      lot_id: lot?.id ?? null,
      owner_id: l.ownerId ?? null,
      qty: format(parse(l.qty, QTY), QTY),
      value: format(0n, VALUE),
    })
  }
  await deps.t.adjustmentLines.delete({ adjustment_id: a.id })
  for (const row of rows) await deps.t.adjustmentLines.insert(row)
}

async function setStatus(deps: StockDeps, ctx: Ctx, a: AdjustmentRow, status: AdjustmentStatus, extra: Partial<AdjustmentRow> = {}): Promise<AdjustmentRow> {
  const patch = { status, ...extra, updated_at: ctx.now().toISOString() }
  const version = await deps.t.adjustments.updateVersioned({ id: a.id }, a.version, patch)
  ctx.audit.resource(ADJUSTMENT_RESOURCE, a.id, { status: { before: a.status, after: status } })
  return { ...a, ...patch, version }
}

const free = (q: QuantRow) => parse(q.qty, QTY) - parse(q.reserved_qty, QTY)
const quantAt = (deps: StockDeps, l: AdjustmentLineRow) => deps.t.quants.findOne({ variant_id: l.variant_id, location_id: l.location_id, lot_id: l.lot_id, owner_id: l.owner_id })

/** Kırık malı emirden alır: o raftaki ayırmalar, günü en uzak emirden başlayarak çözülür. Çözülen emirleri döner. */
async function displace(deps: StockDeps, ctx: Ctx, l: AdjustmentLineRow, need: bigint): Promise<Set<string>> {
  const freed = new Set<string>()
  const rows = await deps.t.reservations.find({ variant_id: l.variant_id, location_id: l.location_id, lot_id: l.lot_id, owner_id: l.owner_id, status: 'active' })
  const holders = []
  for (const r of rows) {
    const line = r.transfer_line_id ? await deps.t.transferLines.findOne({ id: r.transfer_line_id }) : undefined
    const t = line ? await deps.t.transfers.findOne({ id: line.transfer_id }) : undefined
    // Toplanmış ya da yerleştirilen mal emrin elindedir; raftan alınmaz.
    if (t && !isPicked(t) && !isStaged(t)) holders.push({ r, t })
  }
  holders.sort((a, b) => b.t.scheduled_date.localeCompare(a.t.scheduled_date))
  for (const { r, t } of holders) {
    const q = await quantAt(deps, l)
    if (!q || free(q) >= need) break
    await release(deps, ctx, { transfer_line_id: r.transfer_line_id! })
    freed.add(t.id)
  }
  return freed
}

async function hold(deps: StockDeps, ctx: Ctx, a: AdjustmentRow, all: Map<string, LocationRow>): Promise<void> {
  const freed = new Set<string>()
  for (const l of await linesOf(deps, a.id)) {
    const need = parse(l.qty, QTY)
    let q = await quantAt(deps, l)
    if (q && free(q) < need && parse(q.qty, QTY) >= need) {
      for (const id of await displace(deps, ctx, l, need)) freed.add(id)
      q = await quantAt(deps, l)
    }
    if (!q || free(q) < need) {
      const have = q ? free(q) : 0n
      throw invalid(`lines.${l.sequence - 1}.qty`, __('{path} lokasyonunda en çok {QTY} düşülebilir', { path: all.get(l.location_id)?.path ?? '', QTY: format(have < 0n ? 0n : have, QTY) }))
    }
    await reserveQuant(deps, ctx, q, need, a.warehouse_id, { variantId: l.variant_id, sourceType: ADJUSTMENT_RESOURCE, sourceId: a.id, sourceLineId: l.id, transferLineId: null })
  }
  const s = await loadSettings(deps)
  for (const id of freed) {
    const t = (await deps.t.transfers.findOne({ id }))!
    const status = await reserveLines(deps, ctx, s, t)
    if (status !== t.status) await setTransferStatus(deps, ctx, t, status)
    await ctx.activity.note(TRANSFER_RESOURCE, t.id, sourceText('Ayrılan malın bir kısmı {number} düzeltme fişine alındı; emir yeniden mal aradı.', { number: a.number }))
  }
}

const unhold = (deps: StockDeps, ctx: Ctx, a: AdjustmentRow, status: 'released' | 'consumed') => release(deps, ctx, { source_type: ADJUSTMENT_RESOURCE, source_id: a.id }, status)

/** Fişin güncel maliyetle değeri (ölçek 2); carinin malı sayılmaz. */
async function estimate(deps: StockDeps, a: AdjustmentRow): Promise<bigint> {
  const s = await loadSettings(deps)
  let total = 0n
  for (const l of await linesOf(deps, a.id)) if (!l.owner_id) total += valueOf(parse(l.qty, QTY), await currentCost(deps, s, l.variant_id, a.warehouse_id))
  return total
}

async function approve(deps: StockDeps, ctx: Ctx, a: AdjustmentRow): Promise<AdjustmentRow> {
  const s = await loadSettings(deps)
  const by = ctx.principal?.userId ?? null
  if (s.adjustment_limit && a.created_by && a.created_by === by && (await estimate(deps, a)) > parse(s.adjustment_limit, VALUE))
    throw new AuthorizationError(__('{number} stok ayarındaki tutarı aşıyor; fişi açan kişi onaylayamaz. Onay yetkisi olan başka biri onaylamalı.', { number: a.number }))
  await unhold(deps, ctx, a, 'consumed')
  const all = await locationMap(deps)
  const key = a.reason === 'lost' || a.reason === 'found' ? 'inventory_loss' : 'scrap'
  const other = [...all.values()].find((l) => l.system_key === key)
  if (!other) throw new ConflictError(__('Sanal lokasyonlar açılmamış; önce bir depo tanımlayın.'))
  const posted: PostedMove[] = []
  for (const l of await linesOf(deps, a.id)) {
    const p = await deps.catalog.product(l.variant_id)
    const here = all.get(l.location_id)!
    const m = await postMove(deps, ctx, s, {
      variantId: l.variant_id,
      productLabel: p ? `${p.code} ${p.name}` : l.variant_id,
      qty: parse(l.qty, QTY),
      from: a.reason === 'found' ? other : here,
      to: a.reason === 'found' ? here : other,
      lot: l.lot_id ? ((await deps.t.lots.findOne({ id: l.lot_id })) ?? null) : null,
      ownerId: l.owner_id,
      date: a.date,
      transferId: null,
      transferLineId: null,
      reason: sourceText('{number} düzeltme fişi', { number: a.number }),
    })
    await deps.t.adjustmentLines.update({ id: l.id }, { value: m.move.value })
    posted.push(m)
  }
  const entries = posted.flatMap((p) => p.valuations)
  if (entries.length)
    ctx.publish(ValuationPostedV1, {
      transferId: null,
      documentNo: a.number,
      date: a.date,
      currencyCode: await deps.catalog.currencyCode(),
      entries: entries.map((v) => ({ valuationId: v.id, moveId: v.move_id, variantId: v.variant_id, qty: v.qty, value: v.value, accountRole: v.account_role })),
    })
  const done = await setStatus(deps, ctx, a, 'done', { approved_by: by, done_at: ctx.now().toISOString() })
  if (a.reason === 'found') await promoteWaiting(deps, ctx, s, a.warehouse_id)
  if (a.created_by && a.created_by !== by)
    await ctx.notifications.notify([a.created_by], { kind: 'stock.adjustment-approved', title: sourceText('{number} düzeltme fişi onaylandı', { number: a.number }), body: a.notes, link: `/stock/adjustments/${a.id}`, resource: { type: ADJUSTMENT_RESOURCE, id: a.id } })
  return done
}

const idOnly = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}

export function adjustmentQueryHandlers(deps: StockDeps) {
  const list: QueryHandlerRegistration<{ status?: AdjustmentStatus }, AdjustmentSummaryDto[]> = {
    query: ListAdjustments,
    access: ADJUSTMENT.read,
    validate(input) {
      const r = new InputReader(input ?? {})
      const status = r.text('status') as AdjustmentStatus | undefined
      if (status && !STATUSES.includes(status)) r.issues.push({ path: 'status', message: __('geçersiz durum') })
      r.done()
      return status ? { status } : {}
    },
    async handle(input) {
      const rows = await deps.t.adjustments.find(input.status ? { status: input.status } : {}, { orderBy: [['date', 'desc'], ['number', 'desc']] })
      return Promise.all(rows.map(async (a) => summary(a, await linesOf(deps, a.id))))
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, AdjustmentDto> = {
    query: GetAdjustment,
    access: ADJUSTMENT.read,
    validate: idOnly,
    async handle(input) {
      const a = await deps.t.adjustments.findOne({ id: input.id })
      if (!a) throw new NotFoundError(__('Düzeltme fişi bulunamadı.'))
      return toDto(deps, a)
    },
  }
  return [list, get]
}

export function adjustmentCommandHandlers(deps: StockDeps) {
  const create: CommandHandlerRegistration<AdjustmentInput, AdjustmentDto> = {
    command: CreateAdjustment,
    access: ADJUSTMENT.create,
    validate(input) {
      const r = new InputReader(input)
      const warehouseId = r.text('warehouseId', { required: true, pattern: ID }) ?? ''
      const reason = (r.text('reason', { required: true }) ?? '') as AdjustmentReason
      if (reason && !ADJUSTMENT_REASONS.includes(reason)) r.issues.push({ path: 'reason', message: __('geçersiz seçim') })
      const rest = readRest(r, input)
      r.done()
      return { warehouseId, reason, ...rest }
    },
    async handle(input, ctx) {
      const w = await deps.t.warehouses.findOne({ id: input.warehouseId })
      if (!w || w.is_active !== 1) throw invalid('warehouseId', __('etkin bir depo seçin'))
      const now = ctx.now().toISOString()
      const row: AdjustmentRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(SEQUENCES.adjustment.code),
        warehouse_id: w.id,
        reason: input.reason,
        date: input.date,
        status: 'draft',
        notes: input.notes ?? '',
        return_note: '',
        created_by: ctx.principal?.userId ?? null,
        approved_by: null,
        done_at: null,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.adjustments.insert(row)
      await writeLines(deps, ctx, row, input.lines)
      ctx.audit.resource(ADJUSTMENT_RESOURCE, row.id)
      return toDto(deps, row)
    },
  }
  const update: CommandHandlerRegistration<Pick<AdjustmentInput, 'date' | 'notes' | 'lines'> & { id: string; version: number }, AdjustmentDto> = {
    command: UpdateAdjustment,
    access: ADJUSTMENT.create,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const rest = readRest(r, input)
      r.done()
      return { id, version, ...rest }
    },
    async handle(input, ctx) {
      const a = await load(deps, input.id)
      assertStatus(a, ['draft'])
      const patch = { date: input.date, notes: input.notes ?? '', updated_at: ctx.now().toISOString() }
      const version = await deps.t.adjustments.updateVersioned({ id: a.id }, input.version, patch)
      await writeLines(deps, ctx, a, input.lines)
      ctx.audit.resource(ADJUSTMENT_RESOURCE, a.id)
      return toDto(deps, { ...a, ...patch, version })
    },
  }
  const submit: CommandHandlerRegistration<{ id: string }, AdjustmentDto> = {
    command: SubmitAdjustment,
    access: ADJUSTMENT.create,
    validate: idOnly,
    async handle(input, ctx) {
      const a = await load(deps, input.id)
      assertStatus(a, ['draft'])
      const lines = await linesOf(deps, a.id)
      if (!lines.length) throw new ConflictError(__('{number}: en az bir ürün satırı ekleyin.', { number: a.number }))
      if (a.reason !== 'found') await hold(deps, ctx, a, await locationMap(deps))
      const sent = await setStatus(deps, ctx, a, 'submitted', { return_note: '' })
      const to = (await alertRecipients(deps, [a.warehouse_id])).filter((u) => u !== ctx.principal?.userId)
      if (to.length)
        await ctx.notifications.notify(to, {
          kind: 'stock.adjustment-submitted',
          title: sourceText('{number} düzeltme fişi onay bekliyor', { number: a.number }),
          body: a.notes || sourceText('{count} satır', { count: lines.length }),
          link: `/stock/adjustments/${a.id}`,
          resource: { type: ADJUSTMENT_RESOURCE, id: a.id },
        })
      return toDto(deps, sent)
    },
  }
  const giveBack: CommandHandlerRegistration<{ id: string; note: string }, AdjustmentDto> = {
    command: ReturnAdjustment,
    access: ADJUSTMENT.approve,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const note = r.text('note', { required: true, max: 500 }) ?? ''
      r.done()
      return { id, note }
    },
    async handle(input, ctx) {
      const a = await load(deps, input.id)
      assertStatus(a, ['submitted'])
      await unhold(deps, ctx, a, 'released')
      const back = await setStatus(deps, ctx, a, 'draft', { return_note: input.note })
      await promoteWaiting(deps, ctx, await loadSettings(deps), a.warehouse_id)
      await ctx.activity.note(ADJUSTMENT_RESOURCE, a.id, sourceText('Geri gönderildi: {note}', { note: input.note }))
      if (a.created_by && a.created_by !== ctx.principal?.userId)
        await ctx.notifications.notify([a.created_by], { kind: 'stock.adjustment-returned', title: sourceText('{number} düzeltme fişi geri gönderildi', { number: a.number }), body: input.note, link: `/stock/adjustments/${a.id}`, resource: { type: ADJUSTMENT_RESOURCE, id: a.id } })
      return toDto(deps, back)
    },
  }
  const approveCommand: CommandHandlerRegistration<{ id: string }, AdjustmentDto> = {
    command: ApproveAdjustment,
    access: ADJUSTMENT.approve,
    validate: idOnly,
    async handle(input, ctx) {
      const a = await load(deps, input.id)
      assertStatus(a, ['submitted'])
      return toDto(deps, await approve(deps, ctx, a))
    },
  }
  const cancel: CommandHandlerRegistration<{ id: string }, AdjustmentDto> = {
    command: CancelAdjustment,
    access: ADJUSTMENT.create,
    validate: idOnly,
    async handle(input, ctx) {
      const a = await load(deps, input.id)
      assertStatus(a, ['draft', 'submitted'])
      await unhold(deps, ctx, a, 'released')
      const done = await setStatus(deps, ctx, a, 'cancelled')
      if (a.status === 'submitted') await promoteWaiting(deps, ctx, await loadSettings(deps), a.warehouse_id)
      return toDto(deps, done)
    },
  }
  return [create, update, submit, giveBack, approveCommand, cancel]
}
