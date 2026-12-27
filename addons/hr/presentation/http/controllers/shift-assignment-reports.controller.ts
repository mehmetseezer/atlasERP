/** İnsan kaynakları · Vardiya atamaları: dışa aktarma (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ExportShiftAssignments,
  ListEmployees,
  ListShifts,
  ListShiftAssignmentLinkChoices,
  type ShiftAssignmentDto,
} from '../../../contracts/index.ts'

const PREFIX = 'shift-assignments'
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
  const [employee, shift, baseUser] = await Promise.all([
    readable(async () =>
      (await ctx.queries.ask(ListEmployees, {})).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(async () =>
      (await ctx.queries.ask(ListShifts, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
    ),
    readable(() => ctx.queries.ask(ListShiftAssignmentLinkChoices, { source: 'baseUser' })),
  ])
  return {
    employeeId: employee,
    shiftId: shift,
    plannedByUserId: baseUser,
  }
}
type Options = Awaited<ReturnType<typeof optionsOf>>

interface Column {
  readonly label: string
  /** Raporda görünür; CSV'ye bütün kolonlar yazılır */
  readonly listed: boolean
  /** Sayıysa ekrandaki en az ondalık basamak */
  readonly digits?: number
  readonly text: (d: ShiftAssignmentDto) => string
}
const columnsOf = (o: Options): Column[] => [
  { label: __('Personel'), listed: true, text: (d) => labelOf(o.employeeId, d.employeeId) },
  { label: __('Vardiya'), listed: true, text: (d) => labelOf(o.shiftId, d.shiftId) },
  { label: __('Başlangıç'), listed: true, text: (d) => dmy(d.startDate) },
  { label: __('Bitiş (dahil)'), listed: true, text: (d) => dmy(d.endDate) },
  { label: __('Planlayan'), listed: false, text: (d) => labelOf(o.plannedByUserId, d.plannedByUserId) },
  { label: __('Not'), listed: false, text: (d) => d.notes },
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
const recordRows = (columns: readonly Column[], records: readonly ShiftAssignmentDto[]) =>
  records.map((d) => columns.map((x) => (x.digits === undefined ? x.text(d) : csvNumber(x.text(d)))))

/** Bütün kayıtlar, bütün alanlar */
export async function exportAll(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [records, options] = await Promise.all([ctx.queries.ask(ExportShiftAssignments, {}), optionsOf(ctx)])
  const columns = columnsOf(options)
  return download(PREFIX, columns.map((x) => x.label), recordRows(columns, records))
}
