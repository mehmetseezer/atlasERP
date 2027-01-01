/**
 * Satış işinin takibi (ADR-0070): siparişi onaya gönderme ve geri verme, müşteriye söz verilen tarih, teklif takibi ve
 * belge kopyalama. Onay motorundan ayrıdır: "onaya gönder" siparişi onaylayabilecek kişinin listesine düşürür, onay
 * kuralı ve kredi kontrolü yine onayda çalışır.
 */
import { AuthorizationError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import {
  CopySalesDocument,
  PlanQuotationFollowUp,
  SendBackSalesOrder,
  SetOrderPromiseDate,
  SubmitSalesOrder,
  type CopiedDocumentDto,
  type QuotationDetailDto,
  type SalesLineInput,
  type SalesOrderDetailDto,
} from '../contracts/index.ts'
import { quotationState } from '../domain/sales.ts'
import { ORDER_RESOURCE, O_CONFIRM, O_READ, O_UPDATE, QUOTATION_RESOURCE, Q_UPDATE, type SalesDeps } from './deps.ts'
import { DATE, addDays, assertStatus, assertVisible, resolveHeader, today } from './documents.ts'
import { printed } from './format.ts'
import { notifyRep } from './fulfilment.ts'
import { computeLines, createOrder, orderDetail } from './orders.ts'
import { createQuotation, quotationDetail } from './quotations.ts'
import type { LineRow, OrderRow, QuotationRow } from './rows.ts'
import { customerTermsRow, loadSettings } from './setup.ts'

type Ref = { id: string; version: number }

const readRef = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  const version = r.int('version', { required: true, min: 1 }) ?? 0
  return { r, id, version }
}

async function lockOrder(deps: SalesDeps, ctx: HandlerContext, id: string): Promise<OrderRow> {
  const row = await deps.t.orders.lockForUpdate({ id })
  if (!row) throw new NotFoundError(__('Sipariş bulunamadı.'))
  return assertVisible(ctx, deps.t, row, __('sipariş'))
}

async function lockQuotation(deps: SalesDeps, ctx: HandlerContext, id: string): Promise<QuotationRow> {
  const row = await deps.t.quotations.lockForUpdate({ id })
  if (!row) throw new NotFoundError(__('Teklif bulunamadı.'))
  return assertVisible(ctx, deps.t, row, __('teklif'))
}

/** Temsilcinin üyesi olduğu etkin ekiplerin liderleri */
async function leadersOf(deps: SalesDeps, userId: string | null): Promise<string[]> {
  if (!userId) return []
  const member = await deps.t.teamLines.find({ user_id: userId })
  if (!member.length) return []
  const teams = await deps.t.teams.select({ where: { id: { in: member.map((m) => m.team_id) }, active: 1 } })
  return teams.flatMap((t) => (t.leader_id && t.leader_id !== userId ? [t.leader_id] : []))
}

/**
 * Kopyalanacak satırlar: başlık ve notlar aynen, ürünler güncel fiyat ve iskontoyla. Satılmayan ürün atlanır; listede
 * fiyatı olmayan ürün eski fiyatını ve iskontosunu korur.
 */
async function linesToCopy(deps: SalesDeps, source: readonly LineRow[], date: string, priced: (lines: SalesLineInput[]) => Promise<ReadonlySet<number>>) {
  const kept: LineRow[] = []
  const skipped: string[] = []
  for (const l of source) {
    if (l.type === 'product' && !(l.variant_id && (await deps.products.sellable(l.variant_id, date)).sellable)) skipped.push(l.description)
    else kept.push(l)
  }
  const fresh = kept.map((l): SalesLineInput => ({
    type: l.type,
    description: l.description,
    ...(l.variant_id ? { variantId: l.variant_id } : {}),
    ...(l.type === 'product' ? { qty: l.qty } : {}),
    ...(l.uom_code ? { uomCode: l.uom_code } : {}),
    ...(l.is_optional ? { isOptional: true } : {}),
  }))
  const unpriced = await priced(fresh)
  const lines = fresh.map((l, i) => {
    const old = kept[i]!
    return unpriced.has(i) ? { ...l, unitPrice: old.unit_price, discount1: old.discount1, discount2: old.discount2, discount3: old.discount3 } : l
  })
  return { lines, skipped }
}

export function followUpCommandHandlers(deps: SalesDeps) {
  const submit: CommandHandlerRegistration<Ref, SalesOrderDetailDto> = {
    command: SubmitSalesOrder,
    access: O_UPDATE,
    validate(input) {
      const { r, id, version } = readRef(input)
      r.done()
      return { id, version }
    },
    async handle(input, ctx) {
      const o = await lockOrder(deps, ctx, input.id)
      assertStatus(['draft'], o.status, __('Yalnızca taslak sipariş onaya gönderilebilir.'))
      if (o.submitted_at) throw new ValidationError(__('Sipariş zaten onaya gönderildi.'), [])
      if (!(await deps.t.orderLines.count({ document_id: o.id, type: 'product' })))
        throw new ValidationError(__('Ürün satırı olmayan sipariş onaya gönderilemez.'), [])
      const me = ctx.principal?.userId ?? null
      const now = ctx.now().toISOString()
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, { submitted_at: now, submitted_by: me, updated_at: now })
      const leaders = [...new Set([...(await leadersOf(deps, o.sales_rep_user_id)), ...(await leadersOf(deps, me))])]
      if (leaders.length)
        await ctx.notifications.notify(leaders, {
          kind: 'sales.order-submitted',
          title: sourceText('Onayınızı bekleyen satış siparişi'),
          body: sourceText('{customer} · {total} {currency}', {
            customer: (await deps.partners.get(o.customer_id))?.name ?? '',
            total: printed.money(o.total),
            currency: o.currency_code,
          }),
          link: `/sales/orders/${o.id}`,
          resource: { type: ORDER_RESOURCE, id: o.id },
        })
      await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Sipariş onaylanmak üzere gönderildi.'))
      ctx.audit.resource(ORDER_RESOURCE, o.id, { submitted: { after: now } })
      return orderDetail(deps, ctx, o.id)
    },
  }

  const sendBack: CommandHandlerRegistration<Ref & { note: string }, SalesOrderDetailDto> = {
    command: SendBackSalesOrder,
    access: O_CONFIRM,
    validate(input) {
      const { r, id, version } = readRef(input)
      const note = r.text('note', { required: true, max: 500 }) ?? ''
      r.done()
      return { id, version, note }
    },
    async handle(input, ctx) {
      const o = await lockOrder(deps, ctx, input.id)
      if (o.status !== 'draft' || !o.submitted_at) throw new ValidationError(__('Yalnızca onaya gönderilmiş taslak geri verilebilir.'), [])
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, { submitted_at: '', submitted_by: null, updated_at: ctx.now().toISOString() })
      await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Sipariş düzeltilmek üzere geri verildi: {note}', { note: input.note }))
      await notifyRep(deps, ctx, o, sourceText('düzeltme istendi'), input.note, o.submitted_by ? [o.submitted_by] : [])
      ctx.audit.resource(ORDER_RESOURCE, o.id, { submitted: { before: o.submitted_at, after: '' } })
      return orderDetail(deps, ctx, o.id)
    },
  }

  const promise: CommandHandlerRegistration<Ref & { date: string; note?: string }, SalesOrderDetailDto> = {
    command: SetOrderPromiseDate,
    access: O_CONFIRM,
    validate(input) {
      const { r, id, version } = readRef(input)
      const date = r.text('date', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? ''
      const note = r.text('note', { max: 500 })
      r.done()
      return { id, version, date, ...(note ? { note } : {}) }
    },
    async handle(input, ctx) {
      const o = await lockOrder(deps, ctx, input.id)
      assertStatus(['draft', 'pending_approval', 'on_hold', 'confirmed'], o.status, __('Kapanmış siparişe teslim tarihi verilemez.'))
      if (o.status === 'confirmed' && o.delivery_status === 'full') throw new ValidationError(__('Siparişin tamamı sevk edildi; teslim tarihi değişmez.'), [])
      if (input.date < today(ctx)) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'date', message: __('geçmiş bir gün söz verilemez') }])
      await deps.t.orders.updateVersioned({ id: o.id }, input.version, { committed_date: input.date, updated_at: ctx.now().toISOString() })
      // Depo aynı güne çalışsın diye açık sevk emrinin tarihi de değişir.
      if (o.status === 'confirmed' && deps.modules.has('stock')) await deps.stock.reschedule(o.id, input.date)
      const params = { before: printed.day(o.committed_date), after: printed.day(input.date), note: input.note ? ` ${input.note}` : '' }
      await ctx.activity.note(
        ORDER_RESOURCE,
        o.id,
        o.committed_date
          ? sourceText('Söz verilen teslim tarihi {before} yerine {after} oldu.{note}', params)
          : sourceText('Müşteriye {after} teslim sözü verildi.{note}', params)
      )
      // Tarihi yönetici değiştirdiyse müşteriye haber verecek kişi temsilcidir.
      await notifyRep(deps, ctx, o, sourceText('teslim tarihi {date}', { date: printed.day(input.date) }), input.note)
      ctx.audit.resource(ORDER_RESOURCE, o.id, { committedDate: { before: o.committed_date, after: input.date } })
      return orderDetail(deps, ctx, o.id)
    },
  }

  const plan: CommandHandlerRegistration<Ref & { date?: string; note?: string }, QuotationDetailDto> = {
    command: PlanQuotationFollowUp,
    access: Q_UPDATE,
    validate(input) {
      const { r, id, version } = readRef(input)
      const date = r.text('date', { pattern: DATE, patternMessage: __('YYYY-AA-GG') })
      const note = r.text('note', { max: 500 })
      if (!date && !note) r.issues.push({ path: 'date', message: __('takip günü ya da görüşme notu girin') })
      r.done()
      return { id, version, ...(date ? { date } : {}), ...(note ? { note } : {}) }
    },
    async handle(input, ctx) {
      const q = await lockQuotation(deps, ctx, input.id)
      const day = today(ctx)
      assertStatus(['sent'], quotationState(q.status, q.valid_until, day), __('Yalnızca gönderilmiş ve süresi dolmamış teklif takip edilir.'))
      if (input.date && input.date < day) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'date', message: __('geçmiş bir gün seçilemez') }])
      await deps.t.quotations.updateVersioned({ id: q.id }, input.version, {
        follow_up_date: input.date ?? '',
        follow_up_note: input.note ?? '',
        updated_at: ctx.now().toISOString(),
      })
      if (input.note) await ctx.activity.note(QUOTATION_RESOURCE, q.id, sourceText('Müşteri görüşmesi: {note}', { note: input.note }))
      ctx.audit.resource(QUOTATION_RESOURCE, q.id, { followUpDate: { before: q.follow_up_date, after: input.date ?? '' } })
      return quotationDetail(deps, ctx, q.id)
    },
  }

  const copy: CommandHandlerRegistration<{ kind: 'quotation' | 'order'; id: string }, CopiedDocumentDto> = {
    command: CopySalesDocument,
    // Yeni belge açma izni aşağıda belge türüne göre denetlenir.
    access: O_READ,
    validate(input) {
      const r = new InputReader(input)
      const kind = r.text('kind', { required: true, pattern: /^(quotation|order)$/ })
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { kind: kind as 'quotation' | 'order', id }
    },
    async handle({ kind, id }, ctx) {
      const isOrder = kind === 'order'
      for (const action of ['read', 'create'])
        if (!(await ctx.can(`sales.${kind}.${action}`)))
          throw new AuthorizationError(isOrder ? __('Satış siparişi açma yetkiniz yok.') : __('Satış teklifi açma yetkiniz yok.'))
      const old = await (isOrder ? deps.t.orders : deps.t.quotations).findOne({ id })
      if (!old) throw new NotFoundError(isOrder ? __('Sipariş bulunamadı.') : __('Teklif bulunamadı.'))
      await assertVisible(ctx, deps.t, old, isOrder ? __('sipariş') : __('teklif'))
      const customer = await deps.partners.get(old.customer_id)
      const [pricelists, users, terms, delivery] = await Promise.all([
        deps.products.pricelists(),
        deps.refs.users(),
        deps.refs.paymentTerms(),
        deps.refs.incoterms(),
      ])
      const among = (value: string | null, rows: ReadonlyArray<{ id: string }> | undefined) => (value && rows?.some((x) => x.id === value) ? value : undefined)
      const day = today(ctx)
      const picked = {
        contactPersonId: among(old.contact_person_id, customer?.people),
        invoiceAddressId: among(old.invoice_address_id, customer?.addresses),
        deliveryAddressId: among(old.delivery_address_id, customer?.addresses),
        pricelistId: among(old.pricelist_id, pricelists),
        paymentTermId: among(old.payment_term_id, terms),
        incoterm: old.incoterm && delivery.some((x) => x.code === old.incoterm) ? old.incoterm : undefined,
        salesRepUserId: among(old.sales_rep_user_id, users),
        notesCustomer: old.notes_customer || undefined,
      }
      const header = {
        customerId: old.customer_id,
        documentDate: day,
        currencyCode: old.currency_code,
        ...(Object.fromEntries(Object.entries(picked).filter(([, v]) => v !== undefined)) as { [K in keyof typeof picked]?: string }),
      }
      const source = await (isOrder ? deps.t.orderLines : deps.t.quotationLines).find({ document_id: id }, { orderBy: [['sequence', 'asc']] })
      const resolved = await resolveHeader(deps, ctx, header, (await customerTermsRow(deps, old.customer_id))?.pricelist_id ?? null)
      const { lines, skipped } = await linesToCopy(deps, source, day, async (fresh) => {
        const { issues } = await computeLines(deps, ctx, resolved.header, resolved.customer, fresh)
        return new Set(issues.flatMap((i) => (i.path.endsWith('.unitPrice') ? [Number(i.path.split('.')[1])] : [])))
      })
      const input = { ...header, lines }
      let copyId: string
      if (isOrder) {
        const { warehouse_id: warehouse, invoice_policy: invoicePolicy } = old as OrderRow
        const known = warehouse && deps.modules.has('stock') ? (await deps.stock.warehouses())?.some((w) => w.id === warehouse) : false
        copyId = (await createOrder(deps, ctx, { ...input, invoicePolicy, ...(known ? { warehouseId: warehouse! } : {}) })).id
      } else {
        const validity = (await loadSettings(deps)).quotation_validity_days
        copyId = (await createQuotation(deps, ctx, { ...input, validUntil: addDays(day, validity) })).id
      }
      await ctx.activity.note(isOrder ? ORDER_RESOURCE : QUOTATION_RESOURCE, copyId, skipped.length ? sourceText('{number} belgesinden kopyalandı; fiyatlar güncellendi. Artık satılmadığı için alınmayanlar: {names}', { number: old.number, names: skipped.join(', ') }) : sourceText('{number} belgesinden kopyalandı; fiyatlar güncellendi.', { number: old.number }))
      return { id: copyId, skipped }
    },
  }
  return [submit, sendBack, promise, plan, copy]
}
