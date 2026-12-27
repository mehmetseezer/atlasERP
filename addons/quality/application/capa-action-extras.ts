/** DÖF aksiyonları: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetCapaActionTimeline, type CapaActionTimelineItem } from '../contracts/index.ts'
import { visibleCapaAction } from './capa-action.ts'
import type { CapaActionRow } from './rows.ts'

const READ = { permission: 'quality.capa-action.read' } as const
const RESOURCE = 'quality.capa-action'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'quality.create-capa-action.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'quality.update-capa-action.v1': ['Düzenlendi', 'ti ti-pencil'],
  'quality.complete-capa-action.v1': ['Tamamla', 'ti ti-arrow-right'],
  'quality.reopen-capa-action.v1': ['Yeniden aç', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ subject: 'Aksiyon', capaId: 'DÖF', ownerId: 'Sorumlu', dueOn: 'Termin', notes: 'Açıklama', doneOn: 'Bitiş tarihi', evidence: 'Kanıt' })

export function capaActionExtraQueryHandlers(table: ScopedTable<CapaActionRow>) {
  async function assertReadable(id: string, ctx: Parameters<typeof visibleCapaAction>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleCapaAction(ctx))(row)) throw new NotFoundError(__('DÖF aksiyonu bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, CapaActionTimelineItem[]> = {
    query: GetCapaActionTimeline,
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
  return [timeline]
}
