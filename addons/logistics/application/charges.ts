/** Müşteriye yansıtılan ek ücretler: satırların kaydı ve depoda bekleme ücretinin hesabı (ADR-0077). */
import { ConflictError, NotFoundError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, localDate, sumDecimals, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { ChargeStorage, SaveOrderCharges, type OrderCharge, type OrderChargeKind, type OrderDto } from '../contracts/index.ts'
import { storageFee, sumMoney } from '../domain/charges.ts'
import type { LogisticsDeps } from './deps.ts'
import { recalculate, rollUp } from './flow.ts'
import { assertWholeJob } from './leg-rules.ts'
import { orderChanges, toOrder, type OrderRow } from './order.ts'
import { loadSettings } from './settings.ts'

const UPDATE = { permission: 'logistics.order.update' } as const
const RESOURCE = 'logistics.order'
const MAX_CHARGES = 50
const AMOUNT = /^\d{1,13}([.,]\d{1,2})?$/

export const chargesOf = (row: Pick<OrderRow, 'charges'>) => JSON.parse(row.charges) as OrderCharge[]
/** Müşteriye kesilecek tutar; iptal edilen işte yalnızca ek ücretler */
export const invoicedAmount = (row: Pick<OrderRow, 'status' | 'sale_amount' | 'charges_total'>) => (row.status === 'cancelled' ? row.charges_total : sumDecimals([row.sale_amount, row.charges_total]))

/** Faturada da yazan günler */
const day = (iso: string) => iso.split('-').reverse().join('.')

function readCharges(r: InputReader, raw: unknown): OrderCharge[] {
  if (!Array.isArray(raw) || raw.length > MAX_CHARGES) {
    r.issues.push({ path: 'charges', message: __('en çok {max} satır olabilir', { max: MAX_CHARGES }) })
    return []
  }
  return raw.map((item: unknown, i) => {
    const line = new InputReader(item)
    const kind = (line.text('kind', { required: true, pattern: /^(waiting|handling|extra_stop|storage|cancellation|other)$/, patternMessage: __('listeden bir değer seçin') }) ?? 'other') as OrderChargeKind
    const description = line.text('description', { max: 150 }) ?? ''
    const amount = line.text('amount', { required: true, max: 20, pattern: AMOUNT, patternMessage: __('en çok 2 ondalıklı sayı') })?.replace(',', '.') ?? ''
    if (amount && Number(amount) === 0) line.issues.push({ path: 'amount', message: __('sıfırdan büyük olmalı') })
    r.absorb(`charges.${i}`, line)
    return { kind, description, amount }
  })
}

export function chargeCommandHandlers(deps: LogisticsDeps) {
  const { t } = deps
  async function open(id: string): Promise<OrderRow> {
    const row = await t.orders.lockForUpdate({ id })
    if (!row) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
    assertWholeJob(row)
    if (row.invoice_id || row.status === 'invoiced') throw new ConflictError(__('Faturası açılan işin ücretleri değişmez. Önce faturayı finansta silin ya da iptal edin.'))
    return row
  }
  /** Ücretleri yazar; işin, seferinin ve ana işin kârını yeniden hesaplar. */
  async function save(before: OrderRow, version: number, charges: readonly OrderCharge[], ctx: HandlerContext): Promise<OrderDto> {
    const total = sumMoney(charges.map((c) => c.amount))
    await t.orders.updateVersioned({ id: before.id }, version, { charges: JSON.stringify(charges), charges_total: total, updated_at: ctx.now().toISOString() })
    if (before.has_legs) await rollUp(t, [{ parent_id: before.id }])
    else if (before.trip_id) await recalculate(deps, before.trip_id)
    // İptal edilen işin geliri ve kârı yalnızca ek ücrettir.
    if (before.status === 'cancelled') await t.orders.update({ id: before.id }, { profit: charges.length ? total : null })
    const after = (await t.orders.findOne({ id: before.id }))!
    ctx.audit.resource(RESOURCE, after.id, orderChanges(before, after))
    return toOrder(after)
  }
  const edit: CommandHandlerRegistration<{ id: string; version: number; charges: readonly OrderCharge[] }, OrderDto> = {
    command: SaveOrderCharges as never,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const charges = readCharges(r, (input as { charges?: unknown } | null)?.charges)
      r.done()
      return { id, version, charges }
    },
    handle: async ({ id, version, charges }, ctx) => save(await open(id), version, charges, ctx),
  }
  const storage: CommandHandlerRegistration<{ id: string; version: number }, OrderDto> = {
    command: ChargeStorage,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id, version }
    },
    async handle({ id, version }, ctx) {
      const before = await open(id)
      const { storagePrice, storageFreeDays } = await loadSettings(t.settings)
      if (Number(storagePrice) === 0) throw new ConflictError(__('Önce nakliye ayarlarında paletin günlük depo ücretini girin.'))
      const legs = await t.orders.find({ parent_id: id }, { orderBy: [['leg_no', 'asc']] })
      const at = legs.findIndex((l) => l.depot === 'in' && l.delivered_on)
      const from = legs[at]?.delivered_on
      if (!from) throw new ConflictError(__('Yük henüz depomuza girmemiş. Ücret, depoya çekme ayağı teslim edilince hesaplanır.'))
      const next = legs.slice(at + 1).find((l) => l.depot === 'out')
      const trip = next?.trip_id ? await t.trips.findOne({ id: next.trip_id }) : undefined
      const to = trip?.departed_on ?? localDate(ctx.now())
      const pallets = legs[at]!.pallets ?? before.pallets
      if (!pallets) throw new ConflictError(__('Ücret için işin palet sayısını girin.'))
      const fee = storageFee(from, to, storageFreeDays, pallets, storagePrice)
      if (!fee.days) throw new ConflictError(__('Yük ücretsiz süre içinde; depoda bekleme ücreti yok.'))
      const description = sourceText('{from} - {to}, {days} gün, {pallets} palet, günlük {price} TL', { from: day(from), to: day(to), days: String(fee.days), pallets: String(pallets), price: storagePrice.replace('.', ',') })
      return save(before, version, [...chargesOf(before).filter((c) => c.kind !== 'storage'), { kind: 'storage', description, amount: fee.amount }], ctx)
    },
  }
  return [edit, storage]
}
