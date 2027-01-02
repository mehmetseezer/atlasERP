/** Araçlar: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetVehicleCustomFields, GetVehicleTimeline, type VehicleTimelineItem } from '../contracts/index.ts'
import { visibleVehicle, type VehicleRow } from './vehicle.ts'

const READ = { permission: 'fleet.vehicle.read' } as const
const RESOURCE = 'fleet.vehicle'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'fleet.create-vehicle.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'fleet.update-vehicle.v1': ['Düzenlendi', 'ti ti-pencil'],
  'fleet.service-vehicle.v1': ['Servise al', 'ti ti-arrow-right'],
  'fleet.activate-vehicle.v1': ['Kullanıma al', 'ti ti-arrow-right'],
  'fleet.deactivate-vehicle.v1': ['Kullanım dışı bırak', 'ti ti-arrow-right'],
  'fleet.sell-vehicle.v1': ['Satıldı işaretle', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ plate: 'Plaka', modelId: 'Marka ve model', year: 'Model yılı', capacityKg: 'Taşıma kapasitesi (kg)', fuelType: 'Yakıt türü', usage: 'Kullanım amacı', vin: 'Şasi no', engineNo: 'Motor no', registrationNo: 'Ruhsat seri no', registeredOn: 'Tescil tarihi', ownership: 'Mülkiyet', lessorId: 'Kiralayan cari', contractStart: 'Sözleşme başlangıcı', contractEnd: 'Sözleşme bitişi', monthlyRent: 'Aylık kira (TL)', assetId: 'Sabit kıymet', departmentId: 'Departman', managerId: 'Filo sorumlusu', driverId: 'Sürücü', driverUserId: 'Sürücünün kullanıcısı', odometer: 'Km göstergesi', totalKm: 'Toplam km', soldOn: 'Satış tarihi', notes: 'Notlar' })

export function vehicleExtraQueryHandlers(table: ScopedTable<VehicleRow>) {
  async function assertReadable(id: string, ctx: Parameters<typeof visibleVehicle>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleVehicle(ctx))(row)) throw new NotFoundError(__('Araç bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, VehicleTimelineItem[]> = {
    query: GetVehicleTimeline,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      await assertReadable(input.id, ctx)
      return (await ctx.activity.history(RESOURCE, input.id)).map((e) => {
        const base = { by: e.actorName, at: e.at }
        if (e.kind !== 'change')
          return { ...base, title: { comment: __('Yorum'), note: __('Not'), attachment: __('Dosya eklendi') }[e.kind], icon: 'ti ti-message', text: e.body ?? '' }
        const [title, icon] = ACTIONS[e.action ?? ''] ?? [__('Güncellendi'), 'ti ti-refresh']
        const changed = Object.keys(e.changes ?? {}).flatMap((name) => LABELS[name] ?? [])
        return { ...base, title, icon, text: changed.length ? __('Değişen: {changed}', { changed: changed.join(', ') }) : '' }
      })
    },
  }
  const custom: QueryHandlerRegistration<{ id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }> = {
    query: GetVehicleCustomFields,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { pattern: ID })
      r.done()
      return id ? { id } : {}
    },
    async handle(input, ctx) {
      const definitions = await ctx.customFields.definitions(RESOURCE)
      if (!input.id) return { definitions, values: {} }
      await assertReadable(input.id, ctx)
      return { definitions, values: await ctx.customFields.values(RESOURCE, input.id) }
    },
  }
  return [timeline, custom]
}
