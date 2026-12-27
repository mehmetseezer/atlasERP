/** Filo raporları (Modül Kitapçığı fleet, Raporlar). Kullanıcı yalnızca görebildiği araçların satırlarını alır. */
import { __, sourceText } from '@atlas/kernel'
import { InputReader, localDate, sumDecimals, type QueryHandlerRegistration } from '@atlas/sdk'
import { ComplianceTypeOptions, FleetReportOptions, RunFleetReport, type FleetReportDto, type FleetReportKind } from '../contracts/index.ts'
import { average, deviation, perKm } from '../domain/consumption.ts'
import { rentBetween, total } from '../domain/costs.ts'
import { trackedCompliance } from './attention.ts'
import type { FleetDeps } from './deps.ts'
import type { OdometerLogRow } from './odometer-log.ts'
import type { FleetTables } from './tables.ts'
import { assignmentsOf, fuelIntervals } from './vehicle-state.ts'
import { visibleVehicle, type VehicleRow } from './vehicle.ts'

type Row = FleetReportDto['rows'][number]
type Column = FleetReportDto['columns'][number]
interface Period {
  readonly from: string
  readonly to: string
}
const DATE = /^\d{4}-\d{2}-\d{2}$/
const col = (label: string, type: Column['type'] = 'text'): Column => ({ label, type })
const within = (p: Period, date: string | null) => date !== null && date >= p.from && date <= p.to

/** Sütun toplamları; ilk hücre "Toplam" */
const totals = (columns: readonly Column[], rows: readonly Row[], summed: readonly number[]): string[] =>
  columns.map((_, i) => (i === 0 ? __('Toplam') : summed.includes(i) ? sumDecimals(rows.map((r) => r.cells[i])) : ''))

/** Dönemde gidilen km: dönemden önceki son okumadan (yoksa dönemin ilk okumasından) son okumaya. */
export function kmBetween(readings: readonly OdometerLogRow[], { from, to }: Period): number {
  const km = readings.filter((r) => r.read_on <= to).sort((a, b) => a.total_km! - b.total_km!)
  const start = km.findLast((r) => r.read_on < from) ?? km[0]
  return start ? km.at(-1)!.total_km! - start.total_km! : 0
}

async function costs(t: FleetTables, vehicles: readonly VehicleRow[], p: Period): Promise<FleetReportDto> {
  const columns = [col(__('Araç')), col(__('Km'), 'int'), col(__('Yakıt'), 'money'), col(__('Servis'), 'money'), col(__('Kira'), 'money'), col(__('Sigorta, vergi, muayene'), 'money'), col(__('Hasar ve ceza'), 'money'), col(__('Toplam'), 'money'), col(__('Km başı'), 'money')]
  const [fuel, services, compliances, incidents, readings] = await Promise.all([t.fuelLogs.find(), t.services.find(), t.compliances.find(), t.incidents.find(), t.odometerLogs.find()])
  const rows = vehicles.flatMap((v): Row[] => {
    const own = <T extends { readonly vehicle_id: string }>(list: readonly T[]) => list.filter((x) => x.vehicle_id === v.id)
    const parts = [
      total(own(fuel).filter((x) => within(p, x.fueled_on)).map((x) => x.amount)),
      total(own(services).filter((x) => within(p, x.done_on)).map((x) => x.cost)),
      v.ownership === 'owned' ? total([]) : rentBetween({ monthlyRent: v.monthly_rent, start: v.contract_start, end: earlier(v.contract_end, v.sold_on) }, p.from, p.to),
      total(own(compliances).filter((x) => within(p, x.type === 'mtv' ? (x.paid_on ?? x.valid_to) : x.valid_from)).map((x) => x.amount)),
      total(own(incidents).filter((x) => x.charged_to_driver !== 1 && within(p, x.occurred_on)).map((x) => x.amount)),
    ]
    const sum = parts.reduce((a, b) => a.add(b))
    const km = kmBetween(own(readings), p)
    if (v.status === 'sold' && sum.isZero() && !km) return []
    return [{ vehicleId: v.id, cells: [v.plate, String(km), ...parts.map((x) => x.toDecimalString()), sum.toDecimalString(), perKm(sum.toDecimalString(), km) ?? ''] }]
  })
  const sums = totals(columns, rows, [1, 2, 3, 4, 5, 6, 7])
  return {
    columns,
    rows,
    totals: [...sums.slice(0, 8), rows.length ? (perKm(sums[7]!, Number(sums[1])) ?? '') : ''],
    notes: [
      sourceText('Tutarlar TL ve KDV dahildir. Sigorta, muayene ve emisyon başlangıç gününde, MTV ödendiği gün, ödenmediyse son ödeme gününde sayılır; aylara bölünmez.'),
      sourceText('Kira, sözleşmenin geçerli olduğu gün oranında hesaplanır. Sürücüye yansıtılan ceza ve hasar gidere girmez. Amortisman bu raporda yoktur.'),
    ],
  }
}
const earlier = (a: string | null, b: string | null) => (a && b ? (a < b ? a : b) : (a ?? b))

async function consumption(t: FleetTables, vehicles: readonly VehicleRow[], p: Period): Promise<FleetReportDto> {
  const columns = [col(__('Araç')), col(__('Alınan yakıt'), 'decimal'), col(__('Ölçülen km'), 'int'), col(__('Ortalama (100 km)'), 'decimal'), col(__('Önceki ortalama'), 'decimal'), col(__('Sapma (%)'), 'int')]
  const rows: Row[] = []
  for (const v of vehicles) {
    const { fuel, closed } = await fuelIntervals(t, v.id)
    const bought = fuel.filter((f) => within(p, f.fueled_on))
    if (!bought.length) continue
    const now = closed.filter((i) => within(p, i.date))
    const [value, before] = [average(now), average(closed.filter((i) => i.date < p.from))]
    rows.push({ vehicleId: v.id, cells: [v.plate, sumDecimals(bought.map((f) => f.liters)), String(now.reduce((n, i) => n + i.km, 0)), value ?? '', before ?? '', value && before ? String(deviation(value, before)) : ''] })
  }
  return { columns, rows, totals: totals(columns, rows, [1, 2]), notes: [sourceText('Ortalama, dönemde kapanan tam dolum aralıklarından hesaplanır. Sapma, dönemden önceki ortalamaya göredir. Elektrikli araçta miktar kWh\'dir.')] }
}

async function compliance(t: FleetTables, vehicles: readonly VehicleRow[], today: string): Promise<FleetReportDto> {
  const columns = [col(__('Araç')), col(__('Tür')), col(__('Poliçe no')), col(__('Bitiş'), 'date'), col(__('Kalan gün'), 'int'), col(__('Durum'))]
  const shown = new Set(vehicles.map((v) => v.id))
  const rows = (await trackedCompliance(t, today))
    .filter((c) => shown.has(c.vehicle.id))
    .map((c): Row => ({
      vehicleId: c.vehicle.id,
      cells: [c.vehicle.plate, ComplianceTypeOptions.find((o) => o.value === c.row.type)!.label, c.row.policy_no, c.validTo, String(c.daysLeft), c.daysLeft < 0 ? (c.row.type === 'mtv' ? __('Ödeme gecikti') : __('Süresi doldu')) : __('Geçerli')],
    }))
  return { columns, rows, totals: [], notes: [sourceText('Rapor bugünkü durumu gösterir, dönem süzgecine bakmaz. Her türün yalnızca güncel kaydı ve ödenmemiş MTV taksitleri listelenir.')] }
}

async function drivers(t: FleetTables, vehicles: readonly VehicleRow[], p: Period): Promise<FleetReportDto> {
  const columns = [col(__('Sürücü')), col(__('Araçlar')), col(__('Km'), 'int'), col(__('Yakıt'), 'decimal'), col(__('Yakıt tutarı'), 'money'), col(__('Hasar ve ceza'), 'int'), col(__('Yansıtılan tutar'), 'money')]
  const shown = new Map(vehicles.map((v) => [v.id, v]))
  const [people, fuel, incidents, readings] = await Promise.all([t.drivers.find({}, { orderBy: [['name', 'asc']] }), t.fuelLogs.find(), t.incidents.find(), t.odometerLogs.find()])
  const use = new Map<string, { plates: Set<string>; km: number }>()
  for (const v of vehicles) {
    const own = readings.filter((r) => r.vehicle_id === v.id)
    const at = (sourceId: string) => own.find((r) => r.source_id === sourceId)?.total_km ?? undefined
    const list = await assignmentsOf(t, v.id)
    list.forEach((a, i) => {
      if (a.starts_on > p.to || (a.ends_on && a.ends_on < p.from)) return
      const days = { from: a.starts_on > p.from ? a.starts_on : p.from, to: a.ends_on && a.ends_on < p.to ? a.ends_on : p.to }
      // Devir gününün km'si atama kayıtlarındadır; dönem ortasında kalan uç, okumalardan bulunur.
      const last = own.filter((r) => r.read_on <= days.to).reduce((n, r) => Math.max(n, r.total_km ?? 0), 0)
      const started = days.from === a.starts_on ? at(a.id) : undefined
      const ended = days.to === a.ends_on ? (at(`${a.id}:end`) ?? (list[i - 1] ? at(list[i - 1]!.id) : undefined)) : undefined
      const km = (ended ?? last) - (started ?? (ended ?? last) - kmBetween(own, days))
      const entry = use.get(a.driver_id) ?? { plates: new Set<string>(), km: 0 }
      entry.plates.add(v.plate)
      entry.km += Math.max(km, 0)
      use.set(a.driver_id, entry)
    })
  }
  const rows = people.flatMap((d): Row[] => {
    const own = fuel.filter((f) => f.driver_id === d.id && shown.has(f.vehicle_id) && within(p, f.fueled_on))
    const events = incidents.filter((x) => x.driver_id === d.id && shown.has(x.vehicle_id) && within(p, x.occurred_on))
    const used = use.get(d.id)
    if (!used && !own.length && !events.length) return []
    return [
      {
        vehicleId: null,
        cells: [d.name, [...(used?.plates ?? [])].join(', '), String(used?.km ?? 0), sumDecimals(own.map((f) => f.liters)), total(own.map((f) => f.amount)).toDecimalString(), String(events.length), total(events.filter((x) => x.charged_to_driver === 1).map((x) => x.amount)).toDecimalString()],
      },
    ]
  })
  return { columns, rows, totals: totals(columns, rows, [2, 3, 4, 5, 6]), notes: [sourceText('Yansıtılan tutar bordroya kendiliğinden geçmez; bordro döneminde değişken giriş (kesinti) olarak girilir.')] }
}

export function fleetReportQueryHandlers({ t }: FleetDeps) {
  const run: QueryHandlerRegistration<{ kind: FleetReportKind } & Period, FleetReportDto> = {
    query: RunFleetReport,
    access: { permission: 'fleet.report.read' },
    validate(input) {
      const r = new InputReader(input)
      const kind = r.text('kind', { required: true }) ?? ''
      if (kind && !FleetReportOptions.some((o) => o.value === kind)) r.issues.push({ path: 'kind', message: __('listeden bir rapor seçin') })
      const from = r.text('from', { required: true, max: 10, pattern: DATE }) ?? ''
      const to = r.text('to', { required: true, max: 10, pattern: DATE }) ?? ''
      if (from && to && to < from) r.issues.push({ path: 'to', message: __('başlangıçtan önce olamaz') })
      r.done()
      return { kind: kind as FleetReportKind, from, to }
    },
    async handle({ kind, from, to }, ctx) {
      const vehicles = (await t.vehicles.find({}, { orderBy: [['plate', 'asc']] })).filter(await visibleVehicle(ctx))
      const period = { from, to }
      if (kind === 'cost') return costs(t, vehicles, period)
      if (kind === 'consumption') return consumption(t, vehicles, period)
      if (kind === 'drivers') return drivers(t, vehicles, period)
      return compliance(t, vehicles, localDate(ctx.now()))
    },
  }
  return [run]
}
