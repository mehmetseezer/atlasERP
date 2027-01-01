/**
 * Taşıma işleri: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, sumDecimals, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportOrders,
  ExportOrderReport,
  RunOrderReport,
  type OrderDto,
  type OrderReportDto,
  type OrderReportId,
  type OrderReportInput,
} from '../contracts/index.ts'
import { toOrder, type OrderRow } from './order.ts'

const EXPORT = { permission: 'logistics.order.export' } as const
const REPORT = { permission: 'logistics.order.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: OrderDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<OrderRow>>>
  readonly groups: Readonly<Record<string, (d: OrderDto) => string>>
  readonly totals: Readonly<Record<string, (d: OrderDto) => ReportValue>>
  /** Rapora giren durumlar; verilmezse hepsi */
  readonly states?: readonly string[]
}
const RULES: Readonly<Record<OrderReportId, Rule>> = {
  'customers': {
    date: (d) => d.loadOn ?? '',
    filters: {
      customerId: (v) => ({ customer_id: v }),
      loadType: (v) => ({ load_type: v }),
    },
    groups: {
      customerId: (d) => d.customerId,
      month: (d) => (d.loadOn ?? '').slice(0, 7),
      loadPlace: (d) => d.loadPlace,
      unloadPlace: (d) => d.unloadPlace,
    },
    totals: {
      saleAmount: (d) => (d.status === 'cancelled' ? d.chargesTotal : sumDecimals([d.saleAmount, d.chargesTotal])),
      cost: (d) => d.cost,
      profit: (d) => d.profit,
    },
    states: ['requested', 'planned', 'in_transit', 'delivered', 'invoiced'],
  },
}

function readInput(input: unknown): OrderReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(customers)$/ }) ?? '') as OrderReportId
  const from = r.text('from', { max: 10, pattern: DATE })
  const to = r.text('to', { max: 10, pattern: DATE })
  const group = r.text('group', { max: 60 })
  const split = r.text('split', { max: 60 })
  // Rapor geçersizse öbür girdiler onun kurallarıyla denetlenemez.
  r.done()
  const rule = RULES[report]
  if (group && !Object.hasOwn(rule.groups, group)) r.issues.push({ path: 'group', message: __('bu raporda böyle bir gruplama yok') })
  if (split && (!group || split === group || !Object.hasOwn(rule.groups, split))) r.issues.push({ path: 'split', message: __('bu gruplamayla kullanılamaz') })
  const nested = r.nested('filters')
  const filters: Record<string, string> = {}
  for (const name of Object.keys(rule.filters)) {
    const value = nested.text(name)
    if (value) filters[name] = value
  }
  r.absorb('filters', nested)
  r.done()
  return { report, ...(from ? { from } : {}), ...(to ? { to } : {}), ...(group ? { group } : {}), ...(split ? { split } : {}), filters }
}

export function orderReportQueryHandlers(table: ScopedTable<OrderRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, OrderDto[]> = {
    query: ExportOrders,
    access: EXPORT,
    async handle() {
      return (await table.find({ parent_id: null }, { orderBy: [['created_at', 'desc']] })).map(toOrder)
    },
  }
  async function run(input: OrderReportInput): Promise<OrderReportDto> {
    const rule = RULES[input.report]
    // Ayakların tutarı ana işte toplanır.
    const where: TableWhere<OrderRow> = { parent_id: null }
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = (await table.find(where, { orderBy: [['created_at', 'desc']] })).map(toOrder).filter((d) => !rule.states || rule.states.includes(d.status) || (d.status === 'cancelled' && Number(d.chargesTotal) > 0))
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<OrderReportInput, OrderReportDto> = {
    query: RunOrderReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<OrderReportInput, OrderReportDto> = {
    query: ExportOrderReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
