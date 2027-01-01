/**
 * Siparişin tedarikçiyle takibi (ADR-0072): iletildi işareti, teyit ve söz verilen teslim günü, sipariş kopyalama.
 * Beklenen gün (`expected_date`) bizim isteğimizdir ve değişmez; tedarikçi puanı ona göre ölçülür.
 */
import { NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration } from '@atlas/sdk'
import {
  AcknowledgePurchaseOrder,
  CopyPurchaseOrder,
  MarkPurchaseOrderSent,
  type AcknowledgeOrderInput,
  type PurchaseOrderDetailDto,
  type PurchaseOrderLineInput,
} from '../contracts/index.ts'
import { DATE, ORDER_RESOURCE, O_CREATE, O_UPDATE, today, type PurchaseDeps } from './deps.ts'
import { printed } from './format.ts'
import { assertStatus, createOrder, loadOrder, notifyBuyer, orderDetail, orderLines } from './orders.ts'
import { resolvePrice } from './supplier-prices.ts'

const readRef = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  const version = r.int('version', { required: true, min: 1 }) ?? 0
  return { r, id, version }
}

export function followUpCommandHandlers(deps: PurchaseDeps) {
  const sent: CommandHandlerRegistration<{ id: string; version: number }, PurchaseOrderDetailDto> = {
    command: MarkPurchaseOrderSent,
    access: O_UPDATE,
    validate(input) {
      const { r, id, version } = readRef(input)
      r.done()
      return { id, version }
    },
    async handle(input, ctx) {
      const o = await loadOrder(deps, ctx, input.id, true)
      assertStatus(['confirmed'], o.status, __('Yalnızca onaylı sipariş tedarikçiye iletilir.'))
      if (o.sent_at) throw new ValidationError(__('Sipariş zaten tedarikçiye iletildi.'), [])
      const now = ctx.now().toISOString()
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, { sent_at: now, updated_at: now })
      await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Sipariş tedarikçiye iletildi.'))
      ctx.audit.resource(ORDER_RESOURCE, o.id, { sent: { after: now } })
      return orderDetail(deps, ctx, o.id)
    },
  }

  const acknowledge: CommandHandlerRegistration<AcknowledgeOrderInput, PurchaseOrderDetailDto> = {
    command: AcknowledgePurchaseOrder,
    access: O_UPDATE,
    validate(input) {
      const { r, id, version } = readRef(input)
      const date = r.text('date', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
      const supplierRef = r.text('supplierRef', { max: 60 })
      const note = r.text('note', { max: 500 })
      r.done()
      return { id, version, ...(date ? { date } : {}), ...(supplierRef ? { supplierRef } : {}), ...(note ? { note } : {}) }
    },
    async handle(input, ctx) {
      const o = await loadOrder(deps, ctx, input.id, true)
      assertStatus(['confirmed'], o.status, __('Yalnızca onaylı siparişe tedarikçi teyidi işlenir.'))
      if (o.receipt_status === 'full') throw new ValidationError(__('Siparişin malı tamamen geldi; teslim günü değişmez.'), [])
      const fail = (message: string) => new ValidationError(__('Geçersiz girdi'), [{ path: 'date', message }])
      // Günü belli olmayan sipariş izlenemez: teyitle birlikte gün de alınır.
      if (!input.date && !o.promised_date && !o.expected_date) throw fail(__('tedarikçinin verdiği günü yazın'))
      if (input.date && input.date !== o.promised_date && input.date < today(ctx)) throw fail(__('geçmiş bir gün yazılamaz'))
      const now = ctx.now().toISOString()
      const before = o.promised_date || o.expected_date
      const promised = input.date ?? o.promised_date
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, {
        sent_at: o.sent_at || now,
        acknowledged_at: now,
        promised_date: promised,
        ...(input.supplierRef ? { supplier_ref: input.supplierRef } : {}),
        updated_at: now,
      })
      const moved = !!input.date && input.date !== before
      // Depo aynı güne hazırlansın diye açık mal kabul emrinin günü de değişir.
      if (moved && deps.modules.has('stock')) await deps.warehouses.reschedule(o.id, input.date!)
      const params = { before: printed.day(before), after: printed.day(promised || before), note: input.note ? ` ${input.note}` : '' }
      await ctx.activity.note(
        ORDER_RESOURCE,
        o.id,
        o.acknowledged_at && moved
          ? sourceText('Tedarikçi teslim gününü {before} yerine {after} olarak değiştirdi.{note}', params)
          : sourceText('Tedarikçi siparişi teyit etti, teslim günü {after}.{note}', params)
      )
      if (moved && o.buyer_user_id !== ctx.principal?.userId)
        await notifyBuyer(deps, ctx, o, sourceText('teslim günü {date}', { date: printed.day(input.date!) }), input.note)
      ctx.audit.resource(ORDER_RESOURCE, o.id, { acknowledged: { before: o.acknowledged_at, after: now }, promisedDate: { before: o.promised_date, after: promised } })
      return orderDetail(deps, ctx, o.id)
    },
  }

  const copy: CommandHandlerRegistration<{ id: string }, { id: string; skipped: readonly string[] }> = {
    command: CopyPurchaseOrder,
    access: O_CREATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      const old = await loadOrder(deps, ctx, id)
      const supplier = await deps.partners.get(old.supplier_id)
      if (!supplier) throw new NotFoundError(__('Tedarikçi bulunamadı.'))
      const [users, terms, incoterms, warehouses] = await Promise.all([
        deps.refs.users(),
        deps.refs.paymentTerms(),
        deps.refs.incoterms(),
        deps.modules.has('stock') ? deps.warehouses.list() : [],
      ])
      const among = (value: string | null, rows: ReadonlyArray<{ id: string }>) => (value && rows.some((x) => x.id === value) ? value : undefined)
      const date = today(ctx)
      const lines: PurchaseOrderLineInput[] = []
      const skipped: string[] = []
      for (const l of await orderLines(deps, id)) {
        if (!(await deps.products.purchasable(l.variant_id)).purchasable) {
          skipped.push(l.description)
          continue
        }
        // Güncel fiyatı bulunamayan ürün eski fiyatını korur.
        const price = await resolvePrice(deps, { supplierId: old.supplier_id, variantId: l.variant_id, qty: l.qty_ordered, date, currency: old.currency_code })
        lines.push({
          variantId: l.variant_id,
          description: l.description,
          qty: l.qty_ordered,
          uomCode: l.uom_code,
          ...(price.found ? {} : { unitPrice: l.unit_price }),
          discount: l.discount,
          ...(l.withholding_code ? { withholdingCode: l.withholding_code } : {}),
        })
      }
      const kept = {
        contactPersonId: among(old.contact_person_id, supplier.people),
        paymentTermId: among(old.payment_term_id, terms),
        incoterm: old.incoterm && incoterms.some((x) => x.code === old.incoterm) ? old.incoterm : undefined,
        warehouseId: among(old.warehouse_id, warehouses),
        buyerUserId: ctx.principal?.userId ?? among(old.buyer_user_id, users),
        notesSupplier: old.notes_supplier || undefined,
      }
      const copyId = await createOrder(deps, ctx, {
        supplierId: old.supplier_id,
        orderDate: date,
        currencyCode: old.currency_code,
        billPolicy: old.bill_policy,
        ...(Object.fromEntries(Object.entries(kept).filter(([, v]) => v !== undefined)) as { [K in keyof typeof kept]?: string }),
        lines,
      })
      await ctx.activity.note(
        ORDER_RESOURCE,
        copyId,
        skipped.length
          ? sourceText('{number} siparişinden kopyalandı; fiyatlar güncellendi. Artık satın alınmadığı için alınmayanlar: {names}', { number: old.number, names: skipped.join(', ') })
          : sourceText('{number} siparişinden kopyalandı; fiyatlar güncellendi.', { number: old.number })
      )
      return { id: copyId, skipped }
    },
  }
  return [sent, acknowledge, copy]
}
