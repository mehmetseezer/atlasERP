/**
 * Sabit kıymetler: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportAssets,
  ExportAssetReport,
  RunAssetReport,
  type AssetDto,
  type AssetReportDto,
  type AssetReportId,
  type AssetReportInput,
} from '../contracts/index.ts'
import { toAsset, type AssetRow } from './asset.ts'

const EXPORT = { permission: 'assets.asset.export' } as const
const REPORT = { permission: 'assets.asset.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: AssetDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<AssetRow>>>
  readonly groups: Readonly<Record<string, (d: AssetDto) => string>>
  readonly totals: Readonly<Record<string, (d: AssetDto) => ReportValue>>
}
const RULES: Readonly<Record<AssetReportId, Rule>> = {
  'list': {
    date: (d) => d.acquisitionDate ?? '',
    filters: {
      status: (v) => ({ status: v }),
      classId: (v) => ({ class_id: v }),
      locationId: (v) => ({ location_id: v }),
      custodianUserId: (v) => ({ custodian_user_id: v }),
    },
    groups: {
      classId: (d) => d.classId,
      locationId: (d) => d.locationId ?? '',
      custodianUserId: (d) => d.custodianUserId ?? '',
      month: (d) => (d.acquisitionDate ?? '').slice(0, 7),
    },
    totals: {
      acquisitionCost: (d) => d.acquisitionCost,
    },
  },
}

function readInput(input: unknown): AssetReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(list)$/ }) ?? '') as AssetReportId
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

export function assetReportQueryHandlers(table: ScopedTable<AssetRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, AssetDto[]> = {
    query: ExportAssets,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toAsset)
    },
  }
  async function run(input: AssetReportInput): Promise<AssetReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<AssetRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = (await table.find(where, { orderBy: [['created_at', 'desc']] })).map(toAsset)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<AssetReportInput, AssetReportDto> = {
    query: RunAssetReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<AssetReportInput, AssetReportDto> = {
    query: ExportAssetReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
