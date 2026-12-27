/** Personel belgeleri: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetEmployeeDocumentCustomFields, GetEmployeeDocumentTimeline, type EmployeeDocumentTimelineItem } from '../contracts/index.ts'
import { visibleEmployeeDocument, type EmployeeDocumentRow } from './employee-document.ts'
import type { PeopleTables } from './rows.ts'

const READ = { permission: 'hr.employee-document.read' } as const
const RESOURCE = 'hr.employee-document'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'hr.create-employee-document.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'hr.update-employee-document.v1': ['Düzenlendi', 'ti ti-pencil'],
})
const LABELS: Readonly<Record<string, string>> = translated({ employeeId: 'Personel', typeId: 'Belge türü', documentNo: 'Belge no', issuedOn: 'Belge tarihi', validUntil: 'Geçerlilik bitişi', responsibleUserId: 'Takip eden', notes: 'Notlar' })

export function employeeDocumentExtraQueryHandlers(people: PeopleTables, table: ScopedTable<EmployeeDocumentRow>) {
  async function assertReadable(id: string, ctx: Parameters<typeof visibleEmployeeDocument>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleEmployeeDocument(ctx, people))(row)) throw new NotFoundError(__('Personel belgesi bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, EmployeeDocumentTimelineItem[]> = {
    query: GetEmployeeDocumentTimeline,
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
    query: GetEmployeeDocumentCustomFields,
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
