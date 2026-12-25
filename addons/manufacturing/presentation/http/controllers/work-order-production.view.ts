/** İş emri ekranının üretim bölümleri: malzemeler, operasyonlar, üretim bildirimi, tüketim ve maliyet. */
import { localDate, type HttpRequestContext } from '@atlas/sdk'
import { GetWorkOrderProduction, type OperationStatus, type WorkOrderDto } from '../../../contracts/index.ts'

const PREFIX = 'work-orders'
const num = (v: string, digits = 3) => Number(v).toLocaleString('tr-TR', { maximumFractionDigits: digits })
const money = (v: string, digits = 2) => Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: digits })
const dmy = (iso: string) => iso.split('-').reverse().join('.')
const minutes = (v: string) => `${num(v, 1)} dk`

export const OPERATION: Readonly<Record<OperationStatus, { text: string; variant: string }>> = {
  pending: { text: 'Sırada', variant: 'neutral' },
  ready: { text: 'Hazır', variant: 'info' },
  in_progress: { text: 'Sürüyor', variant: 'info' },
  paused: { text: 'Duraklatıldı', variant: 'warning' },
  done: { text: 'Bitti', variant: 'success' },
}

/** Formların hatadan sonra dolu kalan değerleri */
export interface ProductionValues {
  readonly qty?: string
  readonly scrap?: string
  readonly date?: string
  readonly lotNo?: string
  readonly serials?: string
  readonly note?: string
  readonly reason?: string
}

export async function productionView(ctx: HttpRequestContext, record: WorkOrderDto, given: ProductionValues = {}) {
  const [p, canOperate] = await Promise.all([ctx.queries.ask(GetWorkOrderProduction, { id: record.id }), ctx.can('manufacturing.shopfloor.operate')])
  const working = canOperate && (record.status === 'released' || record.status === 'in_progress')
  const left = Math.max(0, Number(record.qtyPlanned) - Number(record.qtyProduced ?? 0))
  const url = (name: string) => ctx.url(`${PREFIX}.${name}`, { id: record.id })
  const missing = p.materials.filter((m) => Number(m.missing) > 0).length
  return {
    working,
    preview: p.preview,
    uomCode: p.uomCode,
    productName: p.productName,
    tracking: p.tracking,
    missing,
    consumptionHint:
      p.consumption === 'backflush'
        ? 'Malzeme reçeteye göre kendiliğinden düşer. Buradan yalnızca reçeteden fazla ya da farklı kullanılan malzemeyi girin.'
        : 'Kullanılan malzemeyi buradan girin.',
    materials: p.materials.map((m) => ({
      id: m.id,
      label: [m.variantCode, m.variantName].filter(Boolean).join(' · '),
      uomCode: m.uomCode,
      operationNo: m.operationNo ?? '',
      required: num(m.required),
      reserved: num(m.reserved),
      consumed: num(m.consumed),
      missing: Number(m.missing) > 0 ? num(m.missing) : '',
    })),
    operations: p.operations.map((o) => ({
      ...o,
      badge: OPERATION[o.status],
      standard: minutes(o.standardMinutes),
      actual: Number(o.actualMinutes) > 0 ? minutes(o.actualMinutes) : '',
      done: o.status === 'done' ? num(o.qtyDone) : '',
      scrap: o.status === 'done' ? num(o.qtyScrap) : '',
      canStart: working && ['pending', 'ready', 'paused'].includes(o.status),
      canPause: working && o.status === 'in_progress',
      canFinish: working && ['in_progress', 'paused'].includes(o.status),
    })),
    planned: String(Number(record.qtyPlanned)),
    reports: p.reports.map((r) => ({ date: dmy(r.date), qty: num(r.qty), scrap: num(r.scrap), lotNo: r.lotNo, transferNo: r.transferNo, note: r.note })),
    cost: p.cost && {
      final: p.cost.final,
      items: [
        { label: 'Malzeme', value: money(p.cost.materialCost) },
        { label: 'İşçilik ve makine', value: money(p.cost.operationCost) },
        { label: 'Genel üretim gideri', value: money(p.cost.overheadCost) },
        { label: 'Toplam', value: money(p.cost.totalCost) },
        { label: 'Standart birim maliyet', value: money(p.cost.standardUnitCost, 4) },
        { label: 'Gerçekleşen birim maliyet', value: p.cost.actualUnitCost ? money(p.cost.actualUnitCost, 4) : 'İş emri kapanınca hesaplanır' },
      ],
    },
    form: {
      qty: given.qty ?? (left ? String(left) : ''),
      scrap: given.scrap ?? '0',
      date: given.date ?? localDate(new Date()),
      lotNo: given.lotNo ?? record.lotNo,
      serials: given.serials ?? '',
      note: given.note ?? '',
      reason: given.reason ?? '',
    },
    links: { report: url('report-output'), consume: url('consume'), reserve: url('reserve'), operation: url('operation') },
  }
}
