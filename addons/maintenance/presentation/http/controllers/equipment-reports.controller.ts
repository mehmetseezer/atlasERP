/** Bakım · Ekipmanlar: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportEquipmentList,
  ListEquipmentTypes,
  ListEquipmentList,
  ListTeams,
  EquipmentMachine,
  EquipmentCriticalityOptions,
  type EquipmentDto,
} from '../../../contracts/index.ts'
import { outsideOptions } from '../outside.ts'

const PREFIX = 'equipment-list'
interface Option {
  readonly value: string
  readonly label: string
}
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const labelOf = (options: readonly Option[], value: string | null) =>
  value ? (options.find((x) => x.value === value)?.label ?? __('Listede olmayan kayıt')) : ''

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
  const [workcenters, assets, equipmentType, equipment, team] = await Promise.all([
    outsideOptions(ctx, 'workcenter'),
    outsideOptions(ctx, 'asset'),
    readable(async () =>
      (await ctx.queries.ask(ListEquipmentTypes, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListEquipmentList, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListTeams, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
  ])
  return {
    typeId: equipmentType,
    parentId: equipment,
    criticality: EquipmentCriticalityOptions,
    teamId: team,
    /** Modül kurulu değilse null: kolon yazılmaz */
    workcenterId: workcenters,
    assetId: assets,
    status: EquipmentMachine.states.map((s): Option => ({ value: s.id, label: s.label })),
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: EquipmentDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Kod'), listed: true, text: (d) => d.code },
  { label: __('Ad'), listed: true, text: (d) => d.name },
  { label: __('Tür'), listed: true, text: (d) => labelOf(o.typeId, d.typeId) },
  { label: __('Üst ekipman'), listed: true, text: (d) => labelOf(o.parentId, d.parentId) },
  { label: __('Yer'), listed: true, text: (d) => d.location },
  { label: __('Kritiklik'), listed: true, text: (d) => labelOf(o.criticality, d.criticality) },
  { label: __('Sorumlu ekip'), listed: false, text: (d) => labelOf(o.teamId, d.teamId) },
  ...(o.workcenterId ? [{ label: __('İş merkezi'), listed: false, text: (d: EquipmentDto) => labelOf(o.workcenterId!, d.workcenterId) }] : []),
  ...(o.assetId ? [{ label: __('Sabit kıymet'), listed: false, text: (d: EquipmentDto) => labelOf(o.assetId!, d.assetId) }] : []),
  { label: __('Üretici'), listed: false, text: (d) => d.manufacturer },
  { label: __('Model'), listed: false, text: (d) => d.model },
  { label: __('Seri no'), listed: false, text: (d) => d.serialNo },
  { label: __('Devreye alma'), listed: false, text: (d) => dmy(d.commissionedOn) },
  { label: __('Garanti bitişi'), listed: false, text: (d) => dmy(d.warrantyUntil) },
  { label: __('Duruş nedeni'), listed: false, text: (d) => d.downReason },
  { label: __('Notlar'), listed: false, text: (d) => d.notes },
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
const recordRows = (columns: readonly Column[], records: readonly EquipmentDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportEquipmentList, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
