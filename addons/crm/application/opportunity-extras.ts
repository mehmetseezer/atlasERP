/** Fırsatlar: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetOpportunityCustomFields, GetOpportunityTimeline, type OpportunityTimelineItem } from '../contracts/index.ts'
import { visibleOpportunity, type OpportunityRow } from './opportunity.ts'
import type { TeamDirectory } from './team-directory.ts'

const READ = { permission: 'crm.opportunity.read' } as const
const RESOURCE = 'crm.opportunity'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'crm.create-opportunity.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'crm.update-opportunity.v1': ['Düzenlendi', 'ti ti-pencil'],
  'crm.move-opportunity.v1': ['Aşama değişti', 'ti ti-arrows-exchange'],
  'crm.quote-opportunity.v1': ['Teklif hazırla', 'ti ti-arrow-right'],
  'crm.win-opportunity.v1': ['Kazanıldı', 'ti ti-arrow-right'],
  'crm.lose-opportunity.v1': ['Kaybedildi', 'ti ti-arrow-right'],
  'crm.close-lost-opportunity.v1': ['Kaybedildi', 'ti ti-circle-x'],
  'crm.log-contact.v1': ['Görüşme kaydedildi', 'ti ti-phone'],
  'crm.reopen-opportunity.v1': ['Yeniden aç', 'ti ti-arrow-right'],
  'crm.apply-opportunity-event.v1': ['Olayla güncellendi', 'ti ti-activity'],
})
const LABELS: Readonly<Record<string, string>> = translated({ name: 'Ad', partnerId: 'Cari', stageId: 'Aşama', expectedRevenue: 'Beklenen gelir', expectedClose: 'Beklenen kapanış', probability: 'Olasılık (%)', ownerId: 'Sahip', campaignId: 'Kampanya', quotationId: 'Teklif', lostReasonId: 'Kayıp nedeni', lostNote: 'Kayıp notu', amountTotal: 'Ürün toplamı' })

export function opportunityExtraQueryHandlers(teams: TeamDirectory, table: ScopedTable<OpportunityRow>) {
  async function assertReadable(id: string, ctx: Parameters<typeof visibleOpportunity>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleOpportunity(ctx, teams))(row)) throw new NotFoundError(__('Fırsat bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, OpportunityTimelineItem[]> = {
    query: GetOpportunityTimeline,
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
    query: GetOpportunityCustomFields,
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
