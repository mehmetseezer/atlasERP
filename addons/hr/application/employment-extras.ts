/** İstihdam dönemleri: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetEmploymentCustomFields, GetEmploymentTimeline, type EmploymentTimelineItem } from '../contracts/index.ts'
import { type EmploymentRow } from './employment.ts'

const READ = { permission: 'hr.employment.read' } as const
const RESOURCE = 'hr.employment'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'hr.create-employment.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'hr.update-employment.v1': ['Düzenlendi', 'ti ti-pencil'],
  'hr.start-employment.v1': ['İşe başlat', 'ti ti-arrow-right'],
  'hr.terminate-employment.v1': ['İşten çıkar', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ employeeId: 'Personel', startDate: 'İşe giriş tarihi', departmentId: 'Departman', positionId: 'Pozisyon', managerId: 'Yönetici', contractType: 'Sözleşme türü', workType: 'Çalışma şekli', probationEnd: 'Deneme süresi bitişi', sgkWorkplace: 'SGK işyeri sicil no', sgkNo: 'SGK sicil no', endDate: 'Son çalışma günü', terminationCodeId: 'Çıkış nedeni', terminationReason: 'Çıkış açıklaması', remainingLeave: 'Çıkışta kalan izin (gün)' })

export function employmentExtraQueryHandlers(table: ScopedTable<EmploymentRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('İstihdam dönemi bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, EmploymentTimelineItem[]> = {
    query: GetEmploymentTimeline,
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
    query: GetEmploymentCustomFields,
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
