/** Bakım · Ekipman performansı: arıza, duruş, MTBF, MTTR, plan uyumu ve maliyet. */
import { __, decimalText } from '@atlas/kernel'
import { localDate, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListEquipmentTypes, ListTeams, RunEquipmentPerformance, type EquipmentPerformanceInput } from '../../../contracts/index.ts'
import { duration, money } from '../outside.ts'

const DAYS = 90
const ID = /^[0-9a-f-]{36}$/i

/** Adres satırındaki ölçütler; bilinmeyen değer yok sayılır, dönem verilmezse son 90 gün. */
function criteria(ctx: HttpRequestContext): EquipmentPerformanceInput {
  const text = (name: string, pattern: RegExp) => (typeof ctx.query[name] === 'string' && pattern.test(ctx.query[name]) ? ctx.query[name] : '')
  const date = (name: string) => text(name, /^\d{4}-\d{2}-\d{2}$/)
  const to = date('to') || localDate(new Date())
  const from = date('from') || new Date(Date.parse(to) - DAYS * 86_400_000).toISOString().slice(0, 10)
  const [teamId, typeId] = [text('teamId', ID), text('typeId', ID)]
  return { from: from <= to ? from : to, to, ...(teamId ? { teamId } : {}), ...(typeId ? { typeId } : {}) }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const input = criteria(ctx)
  const options = async (permission: string, load: () => Promise<ReadonlyArray<{ id: string; code: string; name: string }>>) =>
    (await ctx.can(permission)) ? (await load()).map((d) => ({ value: d.id, label: `${d.code} · ${d.name}` })) : []
  const [rows, teams, types, canOpen] = await Promise.all([
    ctx.queries.ask(RunEquipmentPerformance, input),
    options('maintenance.team.read', () => ctx.queries.ask(ListTeams, {})),
    options('maintenance.equipment-type.read', () => ctx.queries.ask(ListEquipmentTypes, {})),
    ctx.can('maintenance.equipment.read'),
  ])
  const sum = (pick: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + pick(r), 0)
  return respond.view('maintenance::equipment-list/performance', {
    values: { teamId: '', typeId: '', ...input },
    teams,
    types,
    count: rows.length,
    tiles: [
      { title: __('Arıza'), value: String(sum((r) => r.failures)), icon: 'ti ti-alert-triangle' },
      { title: __('Arıza duruşu'), value: duration(sum((r) => r.breakdownMinutes)), icon: 'ti ti-clock' },
      { title: __('Planlı bakım duruşu'), value: duration(sum((r) => r.maintenanceMinutes)), icon: 'ti ti-tool' },
    ],
    rows: rows.map((r) => ({
      href: canOpen ? ctx.url('equipment-list.show', { id: r.equipmentId }) : '',
      code: r.code,
      cells: [r.name],
      numbers: [String(r.failures), duration(r.breakdownMinutes), duration(r.maintenanceMinutes), duration(r.mtbf), duration(r.mttr), r.compliance === null ? '' : `%${r.compliance}`, money(r.laborCost), money(r.partsCost)],
    })),
    links: {
      action: ctx.url('equipment-list.performance'),
      export: `${ctx.url('equipment-list.performance-export')}?${new URLSearchParams({ ...input })}`,
    },
  })
}

/** Ekrandaki raporun aynı ölçütlerle CSV hâli; süreler dakika. */
export async function exportCsv(ctx: HttpRequestContext): Promise<HttpResponse> {
  const rows = await ctx.queries.ask(RunEquipmentPerformance, criteria(ctx))
  const n = (v: number | string | null) => (v === null ? '' : decimalText(String(v)))
  return {
    kind: 'download',
    filename: `equipment-performance-${localDate(new Date())}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: toCsv(
      [__('Kod'), __('Ekipman'), __('Arıza'), __('Arıza duruşu (dk)'), __('Planlı bakım duruşu (dk)'), 'MTBF (dk)', 'MTTR (dk)', __('Plan uyumu (%)'), __('İşçilik maliyeti'), __('Parça maliyeti')],
      rows.map((r) => [r.code, r.name, n(r.failures), n(r.breakdownMinutes), n(r.maintenanceMinutes), n(r.mtbf), n(r.mttr), n(r.compliance), n(r.laborCost), n(r.partsCost)])
    ),
  }
}
