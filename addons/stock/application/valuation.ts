/** Stok değerleme listesi ve maliyet kapanışı (Modül Kitapçığı stock, "Ekranlar" > Değerleme). */
import { ConflictError, ValidationError, __ } from '@atlas/kernel'
import { localDate, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CloseCostPeriod,
  ListCostClosings,
  ListValuations,
  type AccountRole,
  type CostClosingDto,
  type ValuationEntryDto,
  type ValuationListDto,
} from '../contracts/index.ts'
import { VALUE, format, parse } from '../domain/decimal.ts'
import { flows } from './analysis.ts'
import { VALUATION_CLOSE, VALUATION_READ, type StockDeps } from './deps.ts'
import type { StockProduct } from './ports/catalog.ts'
import type { CostClosingRow } from './rows.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/
const ROLES: readonly AccountRole[] = ['inventory', 'cogs', 'variance', 'scrap', 'production']

const toClosing = (r: CostClosingRow): CostClosingDto => ({
  id: r.id,
  period: r.period,
  periodEnd: r.period_end,
  totalValue: r.total_value,
  warehouses: JSON.parse(r.warehouses) as CostClosingDto['warehouses'],
  closedBy: r.closed_by,
  closedAt: r.closed_at,
})

/** Ayın son günü (YYYY-AA-GG) */
const monthEnd = (period: string) => {
  const [y, m] = period.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}
const nextPeriod = (period: string) => {
  const [y, m] = period.split('-').map(Number) as [number, number]
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

export function valuationHandlers(deps: StockDeps) {
  const list: QueryHandlerRegistration<{ from?: string; to?: string; accountRole?: AccountRole }, ValuationListDto> = {
    query: ListValuations,
    access: VALUATION_READ,
    validate(input) {
      const r = new InputReader(input ?? {})
      const from = r.text('from', { pattern: DATE })
      const to = r.text('to', { pattern: DATE })
      const role = r.text('accountRole')
      if (role && !ROLES.includes(role as AccountRole)) r.issues.push({ path: 'accountRole', message: __('geçersiz hesap rolü') })
      r.done()
      return { ...(from ? { from } : {}), ...(to ? { to } : {}), ...(role ? { accountRole: role as AccountRole } : {}) }
    },
    async handle(input, ctx) {
      const today = localDate(ctx.now())
      const to = input.to ?? today
      const from = input.from ?? `${to.slice(0, 7)}-01`
      const moves = new Map((await deps.t.moves.find()).filter((m) => m.date >= from && m.date <= to).map((m) => [m.id, m]))
      const products = new Map<string, StockProduct | undefined>()
      const rows: ValuationEntryDto[] = []
      const totals = new Map<AccountRole, bigint>()
      for (const v of await deps.t.valuations.find({}, { orderBy: [['created_at', 'asc']] })) {
        const m = moves.get(v.move_id)
        if (!m || (input.accountRole && v.account_role !== input.accountRole)) continue
        if (!products.has(v.variant_id)) products.set(v.variant_id, await deps.catalog.product(v.variant_id))
        const p = products.get(v.variant_id)
        rows.push({
          id: v.id,
          date: m.date,
          moveId: m.id,
          variantId: v.variant_id,
          variantCode: p?.code ?? '?',
          variantName: p?.name ?? __('Bilinmeyen ürün'),
          qty: v.qty,
          value: v.value,
          accountRole: v.account_role,
          reason: m.reason,
          transferId: m.transfer_id,
          posted: v.posted === 1,
        })
        totals.set(v.account_role, (totals.get(v.account_role) ?? 0n) + parse(v.value, VALUE))
      }
      rows.sort((a, b) => b.date.localeCompare(a.date))
      return {
        from,
        to,
        currencyCode: await deps.catalog.currencyCode(),
        rows,
        totals: ROLES.filter((r) => totals.has(r)).map((accountRole) => ({ accountRole, value: format(totals.get(accountRole)!, VALUE) })),
      }
    },
  }

  const closings: QueryHandlerRegistration<Record<string, never>, CostClosingDto[]> = {
    query: ListCostClosings,
    access: VALUATION_READ,
    handle: async () => (await deps.t.costClosings.find({}, { orderBy: [['period', 'desc']] })).map(toClosing),
  }

  const close: CommandHandlerRegistration<{ period: string }, CostClosingDto> = {
    command: CloseCostPeriod,
    access: VALUATION_CLOSE,
    validate(input) {
      const r = new InputReader(input)
      const period = r.text('period', { required: true, pattern: PERIOD }) ?? ''
      r.done()
      return { period }
    },
    async handle(input, ctx) {
      const today = localDate(ctx.now())
      const end = monthEnd(input.period)
      if (end >= today) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'period', message: __('yalnızca bitmiş bir ay kapatılabilir') }])
      if (await deps.t.costClosings.findOne({ period: input.period })) throw new ConflictError(__('{period} zaten kapatıldı.', { period: input.period }))
      const last = (await deps.t.costClosings.find({}, { orderBy: [['period', 'desc']], limit: 1 }))[0]
      if (last && input.period < last.period) throw new ConflictError(__('{period} kapalı; daha eski bir ay sonradan kapatılamaz.', { period: last.period }))
      if (last && input.period !== nextPeriod(last.period))
        throw new ConflictError(__('Aylar sırayla kapanır: önce {period} kapatılmalı.', { period: nextPeriod(last.period) }))
      const codes = new Map((await deps.t.warehouses.find()).map((w) => [w.id, w.code]))
      const per = new Map<string, bigint>()
      for (const f of await flows(deps)) if (f.date <= end) per.set(f.warehouseId, (per.get(f.warehouseId) ?? 0n) + f.value)
      const warehouses = [...per]
        .filter(([, v]) => v !== 0n)
        .map(([warehouseId, v]) => ({ warehouseId, warehouseCode: codes.get(warehouseId) ?? '', value: format(v, VALUE) }))
        .sort((a, b) => a.warehouseCode.localeCompare(b.warehouseCode))
      const row: CostClosingRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        period: input.period,
        period_end: end,
        total_value: format([...per.values()].reduce((a, b) => a + b, 0n), VALUE),
        warehouses: JSON.stringify(warehouses),
        closed_by: ctx.principal?.userId ?? null,
        closed_at: ctx.now().toISOString(),
      }
      await deps.t.costClosings.insert(row)
      ctx.audit.resource('stock.cost-closing', row.id)
      return toClosing(row)
    },
  }
  return { queries: [list, closings], commands: [close] }
}
