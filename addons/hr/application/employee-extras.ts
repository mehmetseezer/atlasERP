/** Personeller: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetEmployeeCustomFields, GetEmployeeTimeline, type EmployeeTimelineItem } from '../contracts/index.ts'
import { visibleEmployee } from './people.ts'
import type { PeopleTables } from './rows.ts'

const READ = { permission: 'hr.employee.read' } as const
const RESOURCE = 'hr.employee'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'hr.create-employee.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'hr.update-employee.v1': ['Düzenlendi', 'ti ti-pencil'],
  'hr.record-identity-view.v1': ['Kimlik bilgisi görüntülendi', 'ti ti-lock-open'],
  'hr.update-employee-identity.v1': ['Kimlik bilgisi değiştirildi', 'ti ti-lock'],
})
const LABELS: Readonly<Record<string, string>> = translated({ nationalId: 'TCKN', iban: 'IBAN', disabilityDegree: 'Engellilik derecesi', name: 'Ad soyad', firstName: 'Ad', lastName: 'Soyad', stage: 'Durum', departmentId: 'Departman', positionId: 'Pozisyon', managerId: 'Yönetici', hiredOn: 'İşe giriş tarihi', leftOn: 'Çıkış tarihi', birthDate: 'Doğum tarihi', gender: 'Cinsiyet', maritalStatus: 'Medeni durum', childrenCount: 'Çocuk sayısı', email: 'E-posta', phone: 'Telefon', address: 'Adres', emergencyName: 'Acil durumda aranacak kişi', emergencyPhone: 'Acil durum telefonu', userId: 'Sistem kullanıcısı', notes: 'Not' })

export function employeeExtraQueryHandlers(t: PeopleTables) {
  const table = t.employees
  async function assertReadable(id: string, ctx: Parameters<typeof visibleEmployee>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleEmployee(ctx, t))(row)) throw new NotFoundError(__('Personel bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, EmployeeTimelineItem[]> = {
    query: GetEmployeeTimeline,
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
    query: GetEmployeeCustomFields,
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
