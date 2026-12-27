/** İş merkezleri: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetWorkcenterCustomFields, GetWorkcenterTimeline, type WorkcenterTimelineItem } from '../contracts/index.ts'
import { type WorkcenterRow } from './workcenter.ts'

const READ = { permission: 'manufacturing.workcenter.read' } as const
const RESOURCE = 'manufacturing.workcenter'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'manufacturing.create-workcenter.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'manufacturing.update-workcenter.v1': ['Düzenlendi', 'ti ti-pencil'],
  'manufacturing.down-workcenter.v1': ['Arızalı işaretle', 'ti ti-arrow-right'],
  'manufacturing.maintain-workcenter.v1': ['Bakıma al', 'ti ti-arrow-right'],
  'manufacturing.up-workcenter.v1': ['Yeniden çalıştır', 'ti ti-arrow-right'],
  'manufacturing.close-workcenter.v1': ['Kullanımdan kaldır', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ code: 'Kod', name: 'Ad', capacityHours: 'Günlük kapasite (saat)', efficiency: 'Verimlilik (%)', costPerHour: 'Saat maliyeti', workWeek: 'Çalışma haftası', supplierId: 'Fasoncu', leadDays: 'Fason süresi (gün)', downReason: 'Arıza nedeni', notes: 'Notlar' })

export function workcenterExtraQueryHandlers(table: ScopedTable<WorkcenterRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('İş merkezi bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, WorkcenterTimelineItem[]> = {
    query: GetWorkcenterTimeline,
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
    query: GetWorkcenterCustomFields,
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
