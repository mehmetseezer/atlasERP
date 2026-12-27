/** Yakıt ve servis kaydından satıcı faturası taslağı (iş kuralı 5); faturayı finance açar, kayıt kimliğini saklar. */
import { ConflictError, NotFoundError, ValidationError, sourceText } from '@atlas/kernel'
import { compareDecimals, ID, InputReader, type CommandHandlerRegistration } from '@atlas/sdk'
import { CreateFleetBill, type BillableSource } from '../contracts/index.ts'
import type { FleetDeps } from './deps.ts'
import { visibleFuelLog } from './fuel-log.ts'
import { visibleService } from './service.ts'
import { loadSettings } from './settings.ts'

export function billingCommandHandlers({ t, s }: FleetDeps) {
  const create: CommandHandlerRegistration<{ source: BillableSource; id: string }, { billId: string }> = {
    command: CreateFleetBill,
    access: { permission: 'fleet.bill.create' },
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(fuel-log|service)$/ }) ?? ''
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { source: source as BillableSource, id }
    },
    async handle({ source, id }, ctx) {
      const fuel = source === 'fuel-log' ? await t.fuelLogs.lockForUpdate({ id }) : undefined
      const service = source === 'service' ? await t.services.lockForUpdate({ id }) : undefined
      const row = fuel ?? service
      if (!row || (fuel && !(await visibleFuelLog(ctx))(fuel)) || (service && !(await visibleService(ctx))(service))) throw new NotFoundError(sourceText('Kayıt bulunamadı.'))
      const bills = s.bills()
      if (!bills) throw new ConflictError(sourceText('Finans modülü kurulu değil; satıcı faturası açılamaz.'))
      if (row.bill_id && (await bills.exists(row.bill_id))) throw new ConflictError(sourceText('Bu kaydın satıcı faturası zaten var.'))
      const gross = fuel ? fuel.amount : (service!.cost ?? '0')
      if (!row.vendor_id || compareDecimals(gross, '0') <= 0) throw new ValidationError(sourceText('Fatura için önce kayıtta tedarikçi ve tutar girin.'))
      const { vatRate, costCenter } = await loadSettings(t.settings)
      const vehicle = (await t.vehicles.findOne({ id: row.vehicle_id }))!
      const center = costCenter === 'department' && vehicle.department_id ? await s.costCenter(vehicle.department_id) : ''
      const work = fuel ? sourceText('yakıt, {replace} lt{receipt_no}', { replace: fuel.liters.replace('.', ','), receipt_no: fuel.receipt_no ? sourceText(', fiş {receipt_no}', { receipt_no: fuel.receipt_no }) : '' }) : ((await t.serviceTypes.findOne({ id: service!.type_id }))?.name ?? 'servis')
      const billId = await bills.draft({
        source: { type: fuel ? 'fleet.fuel-log' : 'fleet.service', id },
        // Silinen ya da iptal edilen faturanın yerine yenisi açılabilsin diye sürüm de anahtardadır.
        idempotencyKey: `fleet.${source}:${id}:${row.version}`,
        partnerId: row.vendor_id,
        date: fuel ? fuel.fueled_on : service!.done_on,
        description: `${vehicle.plate} ${work}`.slice(0, 200),
        gross,
        vatRate,
        notes: [sourceText('Filo kaydı: {number}', { number: row.number }), center ? sourceText('Masraf merkezi: {center}', { center }) : ''].filter(Boolean).join('. '),
      })
      const patch = { bill_id: billId, updated_at: ctx.now().toISOString() }
      if (fuel) await t.fuelLogs.updateVersioned({ id }, row.version, patch)
      else await t.services.updateVersioned({ id }, row.version, patch)
      ctx.audit.resource(`fleet.${source}`, id)
      return { billId }
    },
  }
  return [create]
}
