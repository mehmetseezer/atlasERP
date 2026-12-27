/** Projeler: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetProjectCustomFields, GetProjectTimeline, type ProjectTimelineItem } from '../contracts/index.ts'
import { visibleProject } from './access.ts'
import type { AccessTables, ProjectRow } from './rows.ts'

const READ = { permission: 'project.project.read' } as const
const RESOURCE = 'project.project'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'project.create-project.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'project.update-project.v1': ['Düzenlendi', 'ti ti-pencil'],
  'project.start-project.v1': ['Başlat', 'ti ti-arrow-right'],
  'project.hold-project.v1': ['Beklet', 'ti ti-arrow-right'],
  'project.close-project.v1': ['Projeyi kapat', 'ti ti-arrow-right'],
  'project.cancel-project.v1': ['İptal et', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ code: 'Proje kodu', name: 'Proje adı', partnerId: 'Müşteri', billingType: 'Sözleşme türü', managerUserId: 'Proje yöneticisi', privacy: 'Kimler görür', startDate: 'Başlangıç', endDate: 'Bitiş', budgetHours: 'Bütçe (saat)', budgetAmount: 'Bütçe (tutar)', contractAmount: 'Sözleşme bedeli', currencyCode: 'Para birimi', hourlyRate: 'Saat ücreti', taxId: 'Fatura vergisi', description: 'Açıklama', salesOrderRef: 'Satış siparişi' })

export function projectExtraQueryHandlers(t: AccessTables & { readonly projects: ScopedTable<ProjectRow> }) {
  const table = t.projects
  async function assertReadable(id: string, ctx: Parameters<typeof visibleProject>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleProject(ctx, t))(row)) throw new NotFoundError(__('Proje bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, ProjectTimelineItem[]> = {
    query: GetProjectTimeline,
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
    query: GetProjectCustomFields,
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
