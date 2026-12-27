/** Zimmetler: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetAssetIssueCustomFields, GetAssetIssueTimeline, type AssetIssueTimelineItem } from '../contracts/index.ts'
import { visibleAssetIssue, type AssetIssueRow } from './asset-issue.ts'
import type { PeopleTables } from './rows.ts'

const READ = { permission: 'hr.asset-issue.read' } as const
const RESOURCE = 'hr.asset-issue'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'hr.create-asset-issue.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'hr.update-asset-issue.v1': ['Düzenlendi', 'ti ti-pencil'],
  'hr.issue-asset-issue.v1': ['Teslim et', 'ti ti-arrow-right'],
  'hr.return-asset-issue.v1': ['İade al', 'ti ti-arrow-right'],
  'hr.lose-asset-issue.v1': ['Kayıp ya da hasarlı', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ employeeId: 'Personel', item: 'Verilen eşya', category: 'Tür', assetRef: 'Demirbaş no', serialNo: 'Seri no', issuedOn: 'Teslim tarihi', dueOn: 'İade beklenen tarih', issueCondition: 'Teslimdeki durumu', issuedByUserId: 'Teslim eden', returnedOn: 'İade tarihi', returnCondition: 'İadedeki durumu', notes: 'Notlar' })

export function assetIssueExtraQueryHandlers(people: PeopleTables, table: ScopedTable<AssetIssueRow>) {
  async function assertReadable(id: string, ctx: Parameters<typeof visibleAssetIssue>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleAssetIssue(ctx, people))(row)) throw new NotFoundError(__('Zimmet bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, AssetIssueTimelineItem[]> = {
    query: GetAssetIssueTimeline,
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
    query: GetAssetIssueCustomFields,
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
