/** Makaleler: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetArticleTimeline, type ArticleTimelineItem } from '../contracts/index.ts'
import { type ArticleRow } from './article.ts'

const READ = { permission: 'helpdesk.article.read' } as const
const RESOURCE = 'helpdesk.article'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'helpdesk.create-article.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'helpdesk.update-article.v1': ['Düzenlendi', 'ti ti-pencil'],
  'helpdesk.publish-article.v1': ['Yayımla', 'ti ti-arrow-right'],
  'helpdesk.archive-article.v1': ['Arşivle', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ title: 'Başlık', categoryId: 'Kategori', body: 'Metin', isPublic: 'Müşteriyle paylaşılabilir', helpfulCount: 'Yanıtta kullanım' })

export function articleExtraQueryHandlers(table: ScopedTable<ArticleRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Makale bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, ArticleTimelineItem[]> = {
    query: GetArticleTimeline,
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
