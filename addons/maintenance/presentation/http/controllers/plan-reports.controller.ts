/** Bakım · Bakım planları: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportPlans,
  ListEquipmentList,
  ListMeters,
  ListChecklists,
  ListTeams,
  ListPlanLinkChoices,
  PlanMachine,
  PlanBasisOptions,
  PlanIntervalUnitOptions,
  PlanPriorityOptions,
  type PlanDto,
} from '../../../contracts/index.ts'

const PREFIX = 'plans'
interface Option {
  readonly value: string
  readonly label: string
}
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const labelOf = (options: readonly Option[], value: string | null) =>
  value ? (options.find((x) => x.value === value)?.label ?? __('Listede olmayan kayıt')) : ''
const YES_NO: readonly Option[] = translated([{ value: 'true', label: 'Evet' }, { value: 'false', label: 'Hayır' }])

/** Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

/** Seçenekli alanların etiketleri */
async function optionsOf(ctx: HttpRequestContext) {
  const [equipment, meter, checklist, team, baseUser] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListEquipmentList, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListMeters, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListChecklists, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListTeams, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(() => ctx.queries.ask(ListPlanLinkChoices, { source: 'baseUser' })),
  ])
  return {
    equipmentId: equipment,
    basis: PlanBasisOptions,
    intervalUnit: PlanIntervalUnitOptions,
    meterId: meter,
    checklistId: checklist,
    teamId: team,
    technicianId: baseUser,
    priority: PlanPriorityOptions,
    stopsEquipment: YES_NO,
    status: PlanMachine.states.map((s): Option => ({ value: s.id, label: s.label })),
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: PlanDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Ad'), listed: true, text: (d) => d.name },
  { label: __('Ekipman'), listed: true, text: (d) => labelOf(o.equipmentId, d.equipmentId) },
  { label: __('Tetikleyici'), listed: true, text: (d) => labelOf(o.basis, d.basis) },
  { label: __('Aralık'), listed: true, digits: 0, text: (d) => String(d.intervalCount ?? '') },
  { label: __('Aralık birimi'), listed: true, text: (d) => labelOf(o.intervalUnit, d.intervalUnit) },
  { label: __('Sonraki bakım tarihi'), listed: true, text: (d) => dmy(d.nextDueOn) },
  { label: __('Sayaç'), listed: false, text: (d) => labelOf(o.meterId, d.meterId) },
  { label: __('Sayaç aralığı'), listed: false, digits: 0, text: (d) => d.meterInterval ?? '' },
  { label: __('Sonraki eşik (toplam çalışma)'), listed: false, digits: 0, text: (d) => d.nextDueMeter ?? '' },
  { label: __('Kontrol listesi'), listed: false, text: (d) => labelOf(o.checklistId, d.checklistId) },
  { label: __('Ekip'), listed: false, text: (d) => labelOf(o.teamId, d.teamId) },
  { label: __('Teknisyen'), listed: false, text: (d) => labelOf(o.technicianId, d.technicianId) },
  { label: __('Öncelik'), listed: false, text: (d) => labelOf(o.priority, d.priority) },
  { label: __('Tahmini süre (dk)'), listed: false, digits: 0, text: (d) => String(d.estimatedMinutes ?? '') },
  { label: __('Bakımda ekipman durur'), listed: false, text: (d) => labelOf(o.stopsEquipment, String(d.stopsEquipment)) },
  { label: __('Son bakım'), listed: false, text: (d) => dmy(d.lastDoneOn) },
  { label: __('Son bakımda toplam çalışma'), listed: false, digits: 0, text: (d) => d.lastDoneMeter ?? '' },
  { label: __('Yapılacak iş'), listed: false, text: (d) => d.notes },
  { label: __('Durum'), listed: true, text: (d) => labelOf(o.status, d.status) },
]

const csvNumber = (v: string) => v.replace('.', ',')
function download(name: string, header: readonly string[], rows: ReadonlyArray<readonly string[]>): HttpResponse {
  return {
    kind: 'download',
    filename: `${name}-${localDate(new Date())}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: toCsv(header, rows),
  }
}
const recordRows = (columns: readonly Column[], records: readonly PlanDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportPlans, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
