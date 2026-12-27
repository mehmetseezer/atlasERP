/** Görevler: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetTaskCustomFields, GetTaskTimeline, type TaskTimelineItem } from '../contracts/index.ts'
import { visibleTask } from './access.ts'
import type { AccessTables, TaskRow } from './rows.ts'

const READ = { permission: 'project.task.read' } as const
const RESOURCE = 'project.task'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'project.create-task.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'project.update-task.v1': ['Düzenlendi', 'ti ti-pencil'],
  'project.move-task.v1': ['Durum değişti', 'ti ti-arrows-exchange'],
})
const LABELS: Readonly<Record<string, string>> = translated({ name: 'Görev', projectId: 'Proje', parentId: 'Üst görev', statusId: 'Durum', assigneeId: 'Atanan', priority: 'Öncelik', plannedStart: 'Planlanan başlangıç', plannedEnd: 'Termin', estimateHours: 'Tahmini süre (saat)', billable: 'Faturalanabilir', description: 'Açıklama' })

export function taskExtraQueryHandlers(t: AccessTables & { readonly tasks: ScopedTable<TaskRow> }) {
  const table = t.tasks
  async function assertReadable(id: string, ctx: Parameters<typeof visibleTask>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleTask(ctx, t))(row)) throw new NotFoundError(__('Görev bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, TaskTimelineItem[]> = {
    query: GetTaskTimeline,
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
    query: GetTaskCustomFields,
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
