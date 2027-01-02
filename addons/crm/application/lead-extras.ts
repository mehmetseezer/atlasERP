/** Adaylar: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetLeadCustomFields, GetLeadTimeline, type LeadTimelineItem } from '../contracts/index.ts'
import { visibleLead, type LeadRow } from './lead.ts'
import type { TeamDirectory } from './team-directory.ts'

const READ = { permission: 'crm.lead.read' } as const
const RESOURCE = 'crm.lead'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'crm.create-lead.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'crm.update-lead.v1': ['Düzenlendi', 'ti ti-pencil'],
  'crm.contact-lead.v1': ['Görüşüldü', 'ti ti-arrow-right'],
  'crm.qualify-lead.v1': ['Cariye dönüştür', 'ti ti-arrow-right'],
  'crm.convert-lead.v1': ['Fırsat aç', 'ti ti-arrow-right'],
  'crm.disqualify-lead.v1': ['Ele', 'ti ti-arrow-right'],
  'crm.log-contact.v1': ['Görüşme kaydedildi', 'ti ti-phone'],
  'crm.convert-lead-to-opportunity.v1': ['Fırsata dönüştürüldü', 'ti ti-target-arrow'],
  'crm.reject-lead.v1': ['Elendi', 'ti ti-circle-x'],
  'crm.link-lead-partner.v1': ['Cariye bağlandı', 'ti ti-link'],
})
const LABELS: Readonly<Record<string, string>> = translated({ title: 'Konu', companyName: 'Şirket', contactName: 'Kişi', email: 'E-posta', phone: 'Telefon', industry: 'Sektör', companySize: 'Şirket büyüklüğü', message: 'Talep', taxNumber: 'Vergi no', taxOfficeId: 'Vergi dairesi', sourceId: 'Kaynak', campaignId: 'Kampanya', ownerId: 'Sahip', score: 'Puan', consentMarketing: 'Pazarlama rızası', disqualifyReason: 'Eleme nedeni', partnerId: 'Cari', opportunityId: 'Fırsat', stageId: 'Fırsat aşaması' })

export function leadExtraQueryHandlers(teams: TeamDirectory, table: ScopedTable<LeadRow>) {
  async function assertReadable(id: string, ctx: Parameters<typeof visibleLead>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleLead(ctx, teams))(row)) throw new NotFoundError(__('Aday bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, LeadTimelineItem[]> = {
    query: GetLeadTimeline,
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
    query: GetLeadCustomFields,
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
