/** İş emri ekranının üretim bölümleri: malzemeler, operasyonlar, üretim bildirimi, tüketim ve maliyet. */
import { __, translated, dateText, numberLocale } from '@atlas/kernel'
import { localDate, type HttpRequestContext } from '@atlas/sdk'
import { GetWorkOrderProduction, type OperationStatus, type WorkOrderDto } from '../../../contracts/index.ts'

const PREFIX = 'work-orders'
const num = (v: string, digits = 3) => Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: digits })
const money = (v: string, digits = 2) => Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: digits })
const dmy = (iso: string) => dateText(iso)
const minutes = (v: string) => `${num(v, 1)} dk`

export const OPERATION: Readonly<Record<OperationStatus, { text: string; variant: string }>> = translated({
  pending: { text: 'Sırada', variant: 'neutral' },
  ready: { text: 'Hazır', variant: 'info' },
  in_progress: { text: 'Sürüyor', variant: 'info' },
  paused: { text: 'Duraklatıldı', variant: 'warning' },
  done: { text: 'Bitti', variant: 'success' },
})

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
  const [p, canOperate, canSubcontract] = await Promise.all([
    ctx.queries.ask(GetWorkOrderProduction, { id: record.id }),
    ctx.can('manufacturing.shopfloor.operate'),
    ctx.can('manufacturing.subcontract.manage'),
  ])
  const running = record.status === 'released' || record.status === 'in_progress'
  const working = canOperate && running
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
        ? __('Malzeme reçeteye göre kendiliğinden düşer. Buradan yalnızca reçeteden fazla ya da farklı kullanılan malzemeyi girin.')
        : __('Kullanılan malzemeyi buradan girin.'),
    materials: p.materials.map((m) => ({
      id: m.id,
      label: [m.variantCode, m.variantName].filter(Boolean).join(' · '),
      uomCode: m.uomCode,
      operationNo: m.operationNo ?? '',
      required: num(m.required),
      reserved: num(m.reserved),
      consumed: num(m.consumed),
      outside: Number(m.shipping) + Number(m.atVendor) > 0 ? num(String(Number(m.shipping) + Number(m.atVendor))) : '',
      missing: Number(m.missing) > 0 ? num(m.missing) : '',
    })),
    outside: p.operations.some((o) => o.subcontract),
    subcontracts: p.operations.flatMap((o) => {
      if (!o.subcontract) return []
      const own = p.materials.filter((m) => m.operationNo === o.sequence)
      const some = (of: (m: (typeof own)[number]) => string) => own.some((m) => Number(of(m)) > 0)
      const [shipping, atVendor] = [some((m) => m.shipping), some((m) => m.atVendor)]
      const unsent = own.some((m) => m.reserved !== '' && Number(m.required) - Number(m.consumed) - Number(m.shipping) - Number(m.atVendor) > 0)
      const active = canSubcontract && running && o.status !== 'done'
      const rest = Math.max(0, Number(record.qtyPlanned) - Number(o.qtyDone) - Number(o.qtyScrap))
      return [
        {
          id: o.id,
          title: `${o.sequence}. ${o.name}`,
          items: [
            { label: __('Fasoncu'), value: o.workcenterName },
            { label: __('Durum'), value: o.status === 'done' ? __('Teslim alındı') : !o.subcontract.sent ? __('Gönderilmedi') : shipping ? __('Sevk emri depoda doğrulanmayı bekliyor') : __('Fasoncuda') },
            { label: __('Dönen / fire'), value: `${num(o.qtyDone)} / ${num(o.qtyScrap)}` },
            { label: __('Hizmet siparişi'), value: o.subcontract.serviceOrderNo || __('Yok') },
          ],
          hint: own.length ? '' : __('Reçetede bu operasyona bağlı malzeme yok; gönderince yalnızca iş gönderilmiş sayılır. Malzeme sevki için reçete satırında operasyon numarasını girin.'),
          canSend: active && (!o.subcontract.sent || unsent),
          canReceive: active,
          canTakeBack: canSubcontract && running && (shipping || atVendor),
          rest: String(rest),
        },
      ]
    }),
    operations: p.operations.map((o) => ({
      ...o,
      badge: OPERATION[o.status],
      standard: minutes(o.standardMinutes),
      actual: Number(o.actualMinutes) > 0 ? minutes(o.actualMinutes) : '',
      done: o.status === 'done' || o.subcontract ? num(o.qtyDone) : '',
      scrap: o.status === 'done' || o.subcontract ? num(o.qtyScrap) : '',
      canStart: working && !o.subcontract && ['pending', 'ready', 'paused'].includes(o.status),
      canPause: working && !o.subcontract && o.status === 'in_progress',
      canFinish: working && !o.subcontract && ['in_progress', 'paused'].includes(o.status),
    })),
    planned: String(Number(record.qtyPlanned)),
    reports: p.reports.map((r) => ({ date: dmy(r.date), qty: num(r.qty), scrap: num(r.scrap), lotNo: r.lotNo, transferNo: r.transferNo, note: r.note })),
    cost: p.cost && {
      final: p.cost.final,
      items: [
        { label: __('Malzeme'), value: money(p.cost.materialCost) },
        { label: __('İşçilik ve makine'), value: money(p.cost.operationCost) },
        { label: __('Genel üretim gideri'), value: money(p.cost.overheadCost) },
        ...(Number(p.cost.subcontractCost) > 0 || p.operations.some((o) => o.subcontract) ? [{ label: __('Fason hizmet'), value: money(p.cost.subcontractCost) }] : []),
        { label: __('Toplam'), value: money(p.cost.totalCost) },
        { label: __('Standart birim maliyet'), value: money(p.cost.standardUnitCost, 4) },
        { label: __('Gerçekleşen birim maliyet'), value: p.cost.actualUnitCost ? money(p.cost.actualUnitCost, 4) : __('İş emri kapanınca hesaplanır') },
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
    links: { report: url('report-output'), consume: url('consume'), reserve: url('reserve'), operation: url('operation'), subcontract: url('subcontract') },
  }
}
