/** Fason komutları (ADR-0020): gönder, teslim al, kalan malzemeyi geri al; stok olayından fasoncudaki miktarın güncellenmesi. */
import { DomainError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, defineCommand, localDate, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  ListSubcontractJobs,
  ReceiveFromSubcontractor,
  SendToSubcontractor,
  TakeBackFromSubcontractor,
  type ReceiveFromSubcontractorInput,
  type SubcontractJobDto,
  type WorkOrderDto,
} from '../contracts/index.ts'
import { QTY, format, parse } from '../domain/decimal.ts'
import { fromDay, toDay } from '../domain/mrp.ts'
import { maxOutput } from '../domain/planning.ts'
import { assertEvent } from './make-to-order.ts'
import type { ProductionDeps } from './ports.ts'
import type { WoOperationRow } from './production-rows.ts'
import { OPEN, backflush, closeOperation, materialsOf, operationsOf, orderRef, reserveMissing, show } from './production.ts'
import type { WorkOrderRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { assertTurn, assertUnit, begin, lock, readQty, readRef } from './shopfloor.ts'
import { isSubcontract, materialsFor, refreshMaterials, reportService, settleServices, subcontractRef, type SubcontractOperation } from './subcontract-rules.ts'
import { toWorkOrder, writeWorkOrder } from './work-order.ts'

const MANAGE = { permission: 'manufacturing.subcontract.manage' } as const
const OPERATE = { permission: 'manufacturing.shopfloor.operate' } as const
const RESOURCE = 'manufacturing.work-order'
const qty = (v: string) => parse(v, QTY)

type Ref = { id: string; version: number; operationId: string }
interface Found {
  readonly wo: WorkOrderRow
  readonly op: SubcontractOperation
  readonly all: readonly WoOperationRow[]
}

/** İç komut: sevk emri doğrulandı ya da iptal edildi (yalnızca olay tüketicisi çağırır). */
export const RefreshSubcontract = defineCommand<{ readonly operationId: string; readonly note: string }, void>('manufacturing.refresh-subcontract.v1')

export function subcontractCommandHandlers(deps: ProductionDeps) {
  const { t } = deps
  const command = <I extends Ref>(
    definition: CommandHandlerRegistration<I, WorkOrderDto>['command'],
    extra: (r: InputReader) => Omit<I, keyof Ref>,
    run: (ctx: HandlerContext, input: I, found: Found) => Promise<string>
  ): CommandHandlerRegistration<I, WorkOrderDto> => ({
    command: definition,
    access: MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const value = { ...readRef(r), operationId: r.text('operationId', { required: true, pattern: ID }) ?? '', ...extra(r) } as I
      r.done()
      return value
    },
    async handle(input, ctx) {
      const wo = await lock(deps, input)
      const all = await operationsOf(deps, wo.id)
      const op = all.find((o) => o.id === input.operationId)
      if (!op || !isSubcontract(op)) throw new NotFoundError(__('Fason operasyon bulunamadı.'))
      await ctx.activity.note(RESOURCE, wo.id, await run(ctx, input, { wo, op, all }))
      return toWorkOrder(await writeWorkOrder(deps, ctx, wo, input.version, await begin(deps, ctx, wo)))
    },
  })

  const assertOpen = (op: WoOperationRow) => {
    if (op.status === 'done') throw new DomainError(__('"{name}" operasyonu kapandı.', { name: op.name }))
  }

  const send = command<Ref>(SendToSubcontractor, () => ({}), async (ctx, _input, { wo, op }) => {
    assertOpen(op)
    const partner = await deps.partners.find(op.supplier_id)
    if (!partner) throw new NotFoundError(__('Fasoncu cari bulunamadı.'))
    const materials = await materialsOf(deps, wo.id)
    const lines = materialsFor(materials, op)
      .filter((m) => m.is_stocked === 1)
      .map((m) => ({ m, left: qty(m.qty_required) - qty(m.qty_consumed) - qty(m.qty_shipping) - qty(m.qty_at_vendor) }))
      .filter((x) => x.left > 0n)
    if (!lines.length && op.started_at) throw new DomainError(__('Fasona gönderilecek malzeme kalmadı.'))
    let note = sourceText('"{name}" işi {name2} fasoncusuna gönderildi.', { name: op.name, name2: partner.name })
    if (lines.length) {
      const r = await deps.stock.ship({
        source: subcontractRef(wo, op),
        reservedFor: orderRef(wo),
        warehouseId: wo.warehouse_id,
        partner,
        date: localDate(ctx.now()),
        lines: lines.map(({ m, left }) => ({ lineId: m.id, variantId: m.variant_id, qty: format(left, QTY) })),
      })
      // Satırların rezervasyonu sevk emrine geçti.
      for (const { m } of lines) await t.woMaterials.update({ id: m.id }, { qty_reserved: format(0n, QTY) })
      await refreshMaterials(deps, wo, op, materials)
      note = __('"{name}" malzemesi için {name2} fasoncusuna {transferNo} sevk emri açıldı{status}.', { name: op.name, name2: partner.name, transferNo: r.transferNo, status: r.status === 'waiting' ? '; depoda eksik malzeme var' : '' })
    }
    await t.woOperations.update({ id: op.id }, { status: 'in_progress', started_at: op.started_at ?? ctx.now().toISOString(), operator_user_id: ctx.principal?.userId ?? null })
    return note
  })

  const receive = command<ReceiveFromSubcontractorInput>(
    ReceiveFromSubcontractor,
    (r) => {
      const qtyDone = readQty(r, 'qtyDone', true) ?? ''
      const qtyScrap = readQty(r, 'qtyScrap')
      const last = r.bool('last') ?? false
      if (!r.issues.length && !last && Number(qtyDone) + Number(qtyScrap ?? 0) === 0) r.issues.push({ path: 'qtyDone', message: __('teslim alınan miktarı girin') })
      return { qtyDone, last, ...(qtyScrap !== undefined ? { qtyScrap } : {}) }
    },
    async (ctx, input, { wo, op, all }) => {
      assertOpen(op)
      await assertTurn(deps, op, all)
      const [now, scrapNow] = [qty(input.qtyDone), qty(input.qtyScrap ?? '0')]
      const product = await deps.products.find(wo.variant_id)
      if (product) await assertUnit(deps, product.uomCode, [{ path: 'qtyDone', qty: now }, { path: 'qtyScrap', qty: scrapNow }])
      const [done, scrap] = [qty(op.qty_done) + now, qty(op.qty_scrap) + scrapNow]
      const planned = qty(wo.qty_planned)
      const limit = maxOutput(planned, (await loadSettings(t.settings)).overTolerance)
      if (done > limit) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'qtyDone', message: __('en çok {qty_done} teslim alınabilir', { qty_done: show(limit - qty(op.qty_done)) }) }])
      // Fasoncunun kullandığı malzeme ayrıca bildirilmez: tüketim ayarından bağımsız, reçeteye göre düşülür.
      if (now + scrapNow > 0n) await backflush(deps, ctx, wo, done + scrap, (m) => m.operation_no === op.sequence, undefined, true)
      const row = { ...op, qty_done: format(done, QTY), qty_scrap: format(scrap, QTY) }
      if (input.last || done + scrap >= planned) await closeOperation(deps, ctx, wo, op, done, scrap, 0n)
      else
        await t.woOperations.update(
          { id: op.id },
          { status: 'in_progress', started_at: op.started_at ?? ctx.now().toISOString(), qty_done: row.qty_done, qty_scrap: row.qty_scrap }
        )
      await settleServices(deps, [row])
      await reportService(deps, wo, op, done)
      return __('"{name}" fasonundan {now} teslim alındı{scrapNow}.', { name: op.name, now: show(now), scrapNow: scrapNow > 0n ? `, ${show(scrapNow)} fire` : '' })
    }
  )

  const takeBack = command<Ref>(TakeBackFromSubcontractor, () => ({}), async (ctx, _input, { wo, op }) => {
    const before = materialsFor(await materialsOf(deps, wo.id), op)
    const source = subcontractRef(wo, op)
    const shipping = before.some((m) => qty(m.qty_shipping) > 0n)
    const held = before.filter((m) => qty(m.qty_at_vendor) > 0n)
    if (!shipping && !held.length) throw new DomainError(__('Fasoncuda geri alınacak malzeme yok.'))
    if (shipping) await deps.stock.cancelShipments(source)
    if (held.length)
      await deps.stock.takeBack({
        source,
        warehouseId: wo.warehouse_id,
        partnerId: op.supplier_id,
        date: localDate(ctx.now()),
        lines: held.map((m) => ({ lineId: m.id, variantId: m.variant_id, qty: m.qty_at_vendor })),
      })
    await refreshMaterials(deps, wo, op, before)
    await reserveMissing(deps, wo)
    return held.length ? __('"{name}" fasonunda kalan malzeme depoya geri alındı.', { name: op.name }) : `"${op.name}" fason sevk emri iptal edildi.`
  })

  const refresh: CommandHandlerRegistration<{ operationId: string; note: string }, void> = {
    command: RefreshSubcontract,
    access: OPERATE,
    async handle(input, ctx) {
      assertEvent(ctx)
      const op = await t.woOperations.findOne({ id: input.operationId })
      const wo = op && (await t.workOrders.lockForUpdate({ id: op.work_order_id }))
      if (!op || !wo) return
      await refreshMaterials(deps, wo, op, await materialsOf(deps, wo.id))
      if (!(OPEN as readonly string[]).includes(wo.status)) return
      if (input.note) await ctx.activity.note(RESOURCE, wo.id, input.note)
      // İptal edilen sevkin malzemesi yeniden iş emrine ayrılır.
      await reserveMissing(deps, wo)
    },
  }
  return [send, receive, takeBack, refresh]
}

export function subcontractQueryHandlers(deps: ProductionDeps) {
  const list: QueryHandlerRegistration<Record<string, never>, SubcontractJobDto[]> = {
    query: ListSubcontractJobs,
    access: { permission: 'manufacturing.work-order.read' },
    async handle(_input, ctx) {
      const { t } = deps
      const orders = new Map((await t.workOrders.select({ where: { status: { in: OPEN } } })).map((o) => [o.id, o]))
      const ids = [...orders.keys()]
      const operations = ids.length ? (await t.woOperations.select({ where: { work_order_id: { in: ids }, status: { not: 'done' } } })).filter(isSubcontract) : []
      if (!operations.length) return []
      const [materials, centers, services] = await Promise.all([
        t.woMaterials.select({ where: { work_order_id: { in: [...new Set(operations.map((o) => o.work_order_id))] } } }),
        t.workcenters.find({}),
        // Sipariş numarası ek bilgidir; stok izni olmayan kullanıcıda boş kalır.
        (await ctx.can('stock.production.post')) ? deps.stock.services(operations.map((o) => o.id), []) : undefined,
      ])
      const numbers = new Map(services?.orders.map((o) => [o.sourceId, o.orderNo]))
      const today = localDate(ctx.now())
      return operations
        .map((op): SubcontractJobDto => {
          const wo = orders.get(op.work_order_id)!
          const center = centers.find((w) => w.id === op.workcenter_id)
          const shipping = materials.some((m) => m.work_order_id === wo.id && m.operation_no === op.sequence && qty(m.qty_shipping) > 0n)
          const dueBack = op.started_at ? fromDay(toDay(localDate(new Date(op.started_at))) + (center?.lead_days ?? 0)) : null
          return {
            workOrderId: wo.id,
            number: wo.number,
            variantId: wo.variant_id,
            operationName: op.name,
            workcenterName: center?.name ?? '',
            qtyPlanned: wo.qty_planned,
            qtyDone: op.qty_done,
            qtyScrap: op.qty_scrap,
            stage: !op.started_at ? 'to_send' : shipping ? 'shipping' : 'at_vendor',
            sentAt: op.started_at,
            dueBack,
            late: dueBack !== null && dueBack < today,
            serviceOrderNo: numbers.get(op.id) ?? '',
          }
        })
        .sort((a, b) => (a.dueBack ?? '9999').localeCompare(b.dueBack ?? '9999') || a.number.localeCompare(b.number))
    },
  }
  return [list]
}
