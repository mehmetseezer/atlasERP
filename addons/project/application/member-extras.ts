/** Ekip ve ücretler: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetMemberTimeline, type MemberTimelineItem } from '../contracts/index.ts'
import { visibleMember, type Viewer } from './access.ts'
import type { AccessTables, MemberRow } from './rows.ts'

const READ = { permission: 'project.member.read' } as const
const RESOURCE = 'project.member'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'project.create-member.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'project.update-member.v1': ['Düzenlendi', 'ti ti-pencil'],
})
const LABELS: Readonly<Record<string, string>> = translated({ projectId: 'Proje', userId: 'Kullanıcı', role: 'Projedeki görevi', billRate: 'Fatura saat ücreti', costRate: 'Saatlik maliyet' })

export function memberExtraQueryHandlers(t: AccessTables & { readonly members: ScopedTable<MemberRow> }) {
  const table = t.members
  async function assertReadable(id: string, ctx: Viewer) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleMember(ctx, t))(row)) throw new NotFoundError(__('Ekip üyesi bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, MemberTimelineItem[]> = {
    query: GetMemberTimeline,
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
