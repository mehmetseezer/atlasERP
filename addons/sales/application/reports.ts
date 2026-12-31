/**
 * Satış raporları (Modül Kitapçığı sales, "Raporlar"; MVP'de ilk dördü), satış yönetimi çalışma
 * alanı ve proforma numarası (iş kuralı 12).
 */
import { AuthorizationError, DomainError, Money, NotFoundError, convertMoney, __, sourceText, translated } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  GetOrderAging,
  GetPendingDeliveries,
  GetSalesSummary,
  GetSalesWorkspace,
  GetUninvoicedDeliveries,
  IssueProforma,
  type OrderAgingDto,
  type PendingLineReportDto,
  type SalesSummaryDto,
  type SalesWorkspaceDto,
} from '../contracts/index.ts'
import { qty, qtyText } from '../domain/fulfilment.ts'
import { dueDate, isLateOrder } from '../domain/progress.ts'
import { quotationState } from '../domain/sales.ts'
import { documentNo } from './format.ts'
import { DATE, addDays, assertVisible, customerNames, documentScope, today, variantCodes } from './documents.ts'
import { LOCAL_CURRENCY, O_READ, type SalesDeps } from './deps.ts'
import { marginDto, showsMargin } from './margin.ts'
import { teamByUser } from './team-scope.ts'
import type { OrderLineRow, OrderRow } from './rows.ts'

const REPORT = { permission: 'sales.report.read' } as const
export const PROFORMA_SEQUENCE = translated({
  code: 'sales.proforma',
  pattern: 'PF-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Proforma fatura',
} as const)

const SOLD: readonly string[] = ['confirmed', 'done']
const money = (t: string) => Money.parse(t || '0', LOCAL_CURRENCY)
const sum = (items: readonly Money[]) => items.reduce((s, m) => s.add(m), Money.zero(LOCAL_CURRENCY))
const days = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
const localNet = (o: OrderRow) =>
  o.currency_code === LOCAL_CURRENCY
    ? money(o.subtotal)
    : convertMoney(Money.parse(o.subtotal, o.currency_code), o.rate, LOCAL_CURRENCY)
const localLine = (o: OrderRow, l: OrderLineRow) =>
  o.currency_code === LOCAL_CURRENCY
    ? money(l.line_subtotal)
    : convertMoney(Money.parse(l.line_subtotal, o.currency_code), o.rate, LOCAL_CURRENCY)
const activeLines = (lines: readonly OrderLineRow[]) => lines.filter((l) => l.type === 'product' && !l.is_optional)

/** Maliyeti bilinen satırların satışı ve maliyeti */
type Margin = { costed: Money; cost: Money; known: boolean }
const noMargin = (): Margin => ({ costed: Money.zero(LOCAL_CURRENCY), cost: Money.zero(LOCAL_CURRENCY), known: false })

const AGING = translated([
  { key: '0-7', label: '0–7 gün', max: 7 },
  { key: '8-30', label: '8–30 gün', max: 30 },
  { key: '31-60', label: '31–60 gün', max: 60 },
  { key: '61+', label: '61 gün ve üstü', max: Infinity },
] as const)

export async function visibleOrders(deps: SalesDeps, ctx: Parameters<typeof documentScope>[0]) {
  const [rows, scope] = await Promise.all([deps.t.orders.find({}), documentScope(ctx, deps.t)])
  return rows.filter(scope)
}

export async function linesByOrder(deps: SalesDeps, orderIds: ReadonlySet<string>) {
  const map = new Map<string, OrderLineRow[]>()
  for (const l of await deps.t.orderLines.find({}, { orderBy: [['sequence', 'asc']] })) {
    if (!orderIds.has(l.document_id)) continue
    const list = map.get(l.document_id) ?? []
    list.push(l)
    map.set(l.document_id, list)
  }
  return map
}

export function reportQueryHandlers(deps: SalesDeps) {
  const summary: QueryHandlerRegistration<
    { from: string; to: string; groupBy: SalesSummaryDto['groupBy'] },
    SalesSummaryDto
  > = {
    query: GetSalesSummary,
    access: REPORT,
    validate(input) {
      const r = new InputReader(input)
      const from = r.text('from', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? ''
      const to = r.text('to', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG') }) ?? ''
      const groupBy = r.text('groupBy') || 'customer'
      if (!['customer', 'rep', 'team', 'product', 'month'].includes(groupBy))
        r.issues.push({ path: 'groupBy', message: __('geçersiz') })
      if (from && to && from > to) r.issues.push({ path: 'to', message: __('başlangıçtan önce olamaz') })
      r.done()
      return { from, to, groupBy: groupBy as SalesSummaryDto['groupBy'] }
    },
    async handle(input, ctx) {
      const orders = (await visibleOrders(deps, ctx)).filter(
        (o) => SOLD.includes(o.status) && o.document_date >= input.from && o.document_date <= input.to
      )
      const groups = new Map<
        string,
        { label: string; sublabel: string; orders: Set<string>; qty: ReturnType<typeof qty>; net: Money; total: Money } & Margin
      >()
      const add = (
        key: string,
        label: string,
        sublabel: string,
        orderId: string,
        q: string,
        net: Money,
        total: Money
      ) => {
        const g = groups.get(key) ?? {
          label,
          sublabel,
          orders: new Set<string>(),
          qty: qty('0'),
          net: Money.zero(LOCAL_CURRENCY),
          total: Money.zero(LOCAL_CURRENCY),
          ...noMargin(),
        }
        g.orders.add(orderId)
        g.qty = g.qty.add(qty(q))
        g.net = g.net.add(net)
        g.total = g.total.add(total)
        groups.set(key, g)
        return g
      }
      const showMargin = await showsMargin(deps, ctx)
      const lines = showMargin || input.groupBy === 'product' ? await linesByOrder(deps, new Set(orders.map((o) => o.id))) : new Map<string, OrderLineRow[]>()
      const all = noMargin()
      let missingCostCount = 0
      /** Satırın onayda saklanan maliyeti gruba ve genel toplama işlenir. */
      const addMargin = (g: Margin, o: OrderRow, l: OrderLineRow) => {
        if (!showMargin) return
        if (l.cost_snapshot === null) {
          missingCostCount++
          return
        }
        for (const m of [g, all]) {
          m.costed = m.costed.add(localLine(o, l))
          m.cost = m.cost.add(money(l.cost_snapshot))
          m.known = true
        }
      }
      if (input.groupBy === 'product') {
        const variants = await deps.products.variants()
        const names = new Map(variants.map((v) => [v.id, v]))
        for (const o of orders)
          for (const l of activeLines(lines.get(o.id) ?? [])) {
            const v = names.get(l.variant_id!)
            const net = localLine(o, l)
            addMargin(add(l.variant_id!, v?.name ?? l.description, v?.code ?? '', o.id, l.qty, net, net), o, l)
          }
      } else {
        const [customers, users, teams, byUser] = await Promise.all([
          customerNames(deps),
          deps.refs.users(),
          deps.t.teams.find({}),
          teamByUser(deps.t),
        ])
        const teamName = new Map(teams.map((t) => [t.id, t.name]))
        const userName = new Map(users.map((u) => [u.id, u.name]))
        for (const o of orders) {
          const total = money(o.total_local)
          const net = localNet(o)
          let g: Margin
          if (input.groupBy === 'customer') {
            const c = customers.get(o.customer_id)
            g = add(o.customer_id, c?.name ?? '', c?.code ?? '', o.id, '0', net, total)
          } else if (input.groupBy === 'rep') {
            const key = o.sales_rep_user_id ?? '-'
            g = add(
              key,
              o.sales_rep_user_id ? (userName.get(o.sales_rep_user_id) ?? '') : __('Temsilci atanmamış'),
              '',
              o.id,
              '0',
              net,
              total
            )
          } else if (input.groupBy === 'team') {
            const key = o.team_id ?? byUser.get(o.sales_rep_user_id ?? '') ?? '-'
            g = add(key, key === '-' ? __('Ekipsiz') : (teamName.get(key) ?? __('Silinmiş ekip')), '', o.id, '0', net, total)
          } else {
            const month = o.document_date.slice(0, 7)
            g = add(month, month, '', o.id, '0', net, total)
          }
          for (const l of activeLines(lines.get(o.id) ?? [])) addMargin(g, o, l)
        }
      }
      const rows = [...groups.entries()]
        .map(([key, g]) => ({
          key,
          label: g.label,
          sublabel: g.sublabel,
          orderCount: g.orders.size,
          qty: qtyText(g.qty),
          netLocal: g.net.toDecimalString(),
          totalLocal: g.total.toDecimalString(),
          margin: g.known ? marginDto(g.costed, g.cost) : null,
        }))
        .sort((a, b) =>
          input.groupBy === 'month' ? a.key.localeCompare(b.key) : money(b.netLocal).compare(money(a.netLocal))
        )
      return {
        from: input.from,
        to: input.to,
        groupBy: input.groupBy,
        rows,
        totals: {
          orderCount: orders.length,
          netLocal: sum(orders.map(localNet)).toDecimalString(),
          totalLocal: sum(orders.map((o) => money(o.total_local))).toDecimalString(),
          margin: all.known ? marginDto(all.costed, all.cost) : null,
        },
        showMargin,
        missingCostCount,
      }
    },
  }

  const aging: QueryHandlerRegistration<{ asOf?: string }, OrderAgingDto> = {
    query: GetOrderAging,
    access: REPORT,
    async handle(input, ctx) {
      const asOf = input?.asOf && /^\d{4}-\d{2}-\d{2}$/.test(input.asOf) ? input.asOf : today(ctx)
      const [orders, names] = await Promise.all([visibleOrders(deps, ctx), customerNames(deps)])
      const rows = orders
        .filter((o) => o.status === 'confirmed')
        .map((o) => {
          const age = Math.max(0, days(o.document_date, asOf))
          return {
            orderId: o.id,
            number: o.number,
            customerName: names.get(o.customer_id)?.name ?? '',
            documentDate: o.document_date,
            ageDays: age,
            bucket: AGING.find((b) => age <= b.max)!.key,
            deliveryStatus: o.delivery_status,
            invoiceStatus: o.invoice_status,
            totalLocal: o.total_local,
          }
        })
        .sort((a, b) => b.ageDays - a.ageDays)
      return {
        asOf,
        buckets: AGING.map((b) => {
          const inBucket = rows.filter((r) => r.bucket === b.key)
          return {
            key: b.key,
            label: b.label,
            count: inBucket.length,
            totalLocal: sum(inBucket.map((r) => money(r.totalLocal))).toDecimalString(),
          }
        }),
        rows,
      }
    },
  }

  /** Sipariş satırı raporu: koşulu sağlayan satırlar ve açık miktarı. */
  const lineReport = async (
    ctx: Parameters<typeof documentScope>[0],
    statuses: readonly string[],
    open: (l: OrderLineRow) => ReturnType<typeof qty>
  ): Promise<PendingLineReportDto> => {
    const orders = (await visibleOrders(deps, ctx)).filter((o) => statuses.includes(o.status))
    const [lines, names, codes] = await Promise.all([
      linesByOrder(deps, new Set(orders.map((o) => o.id))),
      customerNames(deps),
      variantCodes(deps),
    ])
    const rows: Array<PendingLineReportDto['rows'][number]> = []
    for (const o of [...orders].sort((a, b) => a.document_date.localeCompare(b.document_date)))
      for (const l of activeLines(lines.get(o.id) ?? [])) {
        const q = open(l)
        if (q.isZero() || q.isNegative()) continue
        rows.push({
          orderId: o.id,
          number: o.number,
          customerName: names.get(o.customer_id)?.name ?? '',
          documentDate: o.document_date,
          requestedDate: l.requested_date || o.requested_date,
          sequence: l.sequence,
          variantCode: codes.get(l.variant_id!) ?? '',
          description: l.description,
          uomCode: l.uom_code,
          qtyOrdered: l.qty,
          qtyDelivered: l.qty_delivered,
          qtyInvoiced: l.qty_invoiced,
          qtyOpen: qtyText(q),
        })
      }
    return { rows }
  }

  const pendingDeliveries: QueryHandlerRegistration<Record<string, never>, PendingLineReportDto> = {
    query: GetPendingDeliveries,
    access: REPORT,
    handle: (_input, ctx) => lineReport(ctx, ['confirmed'], (l) => qty(l.qty).subtract(qty(l.qty_delivered))),
  }
  const uninvoiced: QueryHandlerRegistration<Record<string, never>, PendingLineReportDto> = {
    query: GetUninvoicedDeliveries,
    access: REPORT,
    handle: (_input, ctx) =>
      lineReport(ctx, ['confirmed', 'done'], (l) => qty(l.qty_delivered).subtract(qty(l.qty_invoiced))),
  }

  const workspace: QueryHandlerRegistration<Record<string, never>, SalesWorkspaceDto> = {
    query: GetSalesWorkspace,
    access: O_READ,
    async handle(_input, ctx) {
      const now = today(ctx)
      const month = now.slice(0, 7)
      const [orders, names, scope, quotes] = await Promise.all([
        visibleOrders(deps, ctx),
        customerNames(deps),
        documentScope(ctx, deps.t),
        (await ctx.can('sales.quotation.read')) ? deps.t.quotations.find({}) : Promise.resolve([]),
      ])
      const name = (id: string) => names.get(id)?.name ?? ''
      const brief = (o: OrderRow, reason: string) => ({
        id: o.id,
        number: o.number,
        customerName: name(o.customer_id),
        totalLocal: o.total_local,
        reason,
      })
      const held = orders.filter((o) => o.status === 'on_hold')
      const pending = orders.filter((o) => o.status === 'pending_approval')
      const sold = orders.filter((o) => SOLD.includes(o.status) && o.document_date.startsWith(month))
      const open = quotes
        .filter(scope)
        .map((q) => ({ q, state: quotationState(q.status, q.valid_until, now) }))
        .filter(({ state }) => state === 'draft' || state === 'sent')
        .sort((a, b) => a.q.valid_until.localeCompare(b.q.valid_until))
      const byCustomer = new Map<string, { total: Money; count: number }>()
      for (const o of sold) {
        const c = byCustomer.get(o.customer_id) ?? { total: Money.zero(LOCAL_CURRENCY), count: 0 }
        byCustomer.set(o.customer_id, { total: c.total.add(money(o.total_local)), count: c.count + 1 })
      }
      const undelivered = orders
        .filter((o) => o.status === 'confirmed' && o.delivery_status !== 'full' && dueDate(o))
        .sort((a, b) => dueDate(a).localeCompare(dueDate(b)))
      const late = undelivered.filter((o) => isLateOrder({ status: o.status, deliveryStatus: o.delivery_status, dueDate: dueDate(o) }, now))
      const drafts = orders.filter((o) => o.status === 'draft')
      const line = (o: OrderRow) => ({ id: o.id, number: o.number, customerName: name(o.customer_id), dueDate: dueDate(o) })
      return {
        submittedOrders: drafts
          .filter((o) => o.submitted_at)
          .sort((a, b) => a.submitted_at.localeCompare(b.submitted_at))
          .map((o) => ({ id: o.id, number: o.number, customerName: name(o.customer_id), totalLocal: o.total_local, submittedAt: o.submitted_at })),
        draftOrders: drafts.filter((o) => !o.submitted_at).length,
        lateOrders: late.slice(0, 10).map((o) => ({ ...line(o), daysLate: days(dueDate(o), now) })),
        lateCount: late.length,
        upcomingDeliveries: undelivered
          .filter((o) => dueDate(o) >= now && dueDate(o) <= addDays(now, 7))
          .slice(0, 10)
          .map((o) => ({ ...line(o), deliveryStatus: o.delivery_status })),
        followUps: open
          .filter(({ q, state }) => state === 'sent' && q.follow_up_date && q.follow_up_date <= now)
          .sort((a, b) => a.q.follow_up_date.localeCompare(b.q.follow_up_date))
          .map(({ q }) => ({
            id: q.id,
            number: documentNo(q),
            customerName: name(q.customer_id),
            followUpDate: q.follow_up_date,
            note: q.follow_up_note,
            total: q.total,
            currencyCode: q.currency_code,
          })),
        pendingApproval: pending.length,
        onHold: held.length,
        toDeliver: orders.filter((o) => o.status === 'confirmed' && o.delivery_status !== 'full').length,
        openQuotations: open.length,
        monthTotalLocal: sum(sold.map((o) => money(o.total_local))).toDecimalString(),
        monthOrderCount: sold.length,
        heldOrders: held.slice(0, 10).map((o) => brief(o, o.hold_reason)),
        approvalOrders: pending.slice(0, 10).map((o) => brief(o, o.approval_reason)),
        quotations: open.slice(0, 10).map(({ q }) => ({
          id: q.id,
          number: q.number,
          customerName: name(q.customer_id),
          validUntil: q.valid_until,
          total: q.total,
          currencyCode: q.currency_code,
          // Bildirimler: teklif süresi doluyor (3 gün kala)
          expiresSoon: q.valid_until <= addDays(now, 3),
        })),
        topCustomers: [...byCustomer.entries()]
          .sort((a, b) => b[1].total.compare(a[1].total))
          .slice(0, 5)
          .map(([customerId, v]) => ({
            customerId,
            name: name(customerId),
            code: names.get(customerId)?.code ?? '',
            totalLocal: v.total.toDecimalString(),
            orderCount: v.count,
          })),
      }
    },
  }

  return [summary, aging, pendingDeliveries, uninvoiced, workspace]
}

export function proformaCommandHandlers(deps: SalesDeps) {
  const issue: CommandHandlerRegistration<{ kind: 'quotation' | 'order'; id: string }, { proformaNo: string }> = {
    command: IssueProforma,
    access: O_READ,
    validate(input) {
      const r = new InputReader(input)
      const kind = r.text('kind', { required: true })
      if (kind !== 'quotation' && kind !== 'order') r.issues.push({ path: 'kind', message: __('geçersiz') })
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { kind: kind as 'quotation' | 'order', id }
    },
    async handle(input, ctx) {
      if (input.kind === 'quotation' && !(await ctx.can('sales.quotation.read')))
        throw new AuthorizationError(__('Teklifleri görüntüleme yetkiniz yok.'))
      const table = input.kind === 'quotation' ? deps.t.quotations : deps.t.orders
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(input.kind === 'quotation' ? __('Teklif bulunamadı.') : __('Sipariş bulunamadı.'))
      await assertVisible(ctx, deps.t, row, input.kind === 'quotation' ? __('teklif') : __('sipariş'))
      if (row.proforma_no) return { proformaNo: row.proforma_no }
      if ('status' in row && (row.status === 'cancelled' || row.status === 'lost'))
        throw new DomainError(__('İptal edilmiş ya da kaybedilmiş belgeye proforma verilmez.'))
      const lines = await (input.kind === 'quotation' ? deps.t.quotationLines : deps.t.orderLines).find({
        document_id: row.id,
      })
      if (!lines.some((l) => l.type === 'product'))
        throw new DomainError(__('Ürün satırı olmayan belgeye proforma verilmez.'))
      const proformaNo = await ctx.sequences.next(PROFORMA_SEQUENCE.code)
      await table.update({ id: row.id }, { proforma_no: proformaNo, updated_at: ctx.now().toISOString() } as never)
      await ctx.activity.note(
        `sales.${input.kind}`,
        row.id,
        sourceText('{proformaNo} numaralı proforma düzenlendi (mali belge değildir).', { proformaNo })
      )
      ctx.audit.resource(`sales.${input.kind}`, row.id, { proformaNo: { after: proformaNo } })
      return { proformaNo }
    },
  }
  return [issue]
}
