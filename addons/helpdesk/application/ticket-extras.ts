/** Biletler: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetTicketCustomFields, GetTicketTimeline, type TicketTimelineItem } from '../contracts/index.ts'
import { visibleTicket } from './access.ts'
import type { HelpdeskTables } from './tables.ts'

const READ = { permission: 'helpdesk.ticket.read' } as const
const RESOURCE = 'helpdesk.ticket'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'helpdesk.create-ticket.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'helpdesk.update-ticket.v1': ['Düzenlendi', 'ti ti-pencil'],
  'helpdesk.take-ticket.v1': ['Üstlen', 'ti ti-arrow-right'],
  'helpdesk.wait-ticket.v1': ['Müşteri bekleniyor', 'ti ti-arrow-right'],
  'helpdesk.resume-ticket.v1': ['Devam et', 'ti ti-arrow-right'],
  'helpdesk.resolve-ticket.v1': ['Çözüldü', 'ti ti-arrow-right'],
  'helpdesk.reopen-ticket.v1': ['Yeniden aç', 'ti ti-arrow-right'],
  'helpdesk.close-ticket.v1': ['Kapat', 'ti ti-arrow-right'],
  'helpdesk.cancel-ticket.v1': ['İptal et', 'ti ti-arrow-right'],
  'helpdesk.merge-ticket.v1': ['Birleştirildi', 'ti ti-git-merge'],
  'helpdesk.log-ticket-time.v1': ['Süre yazıldı', 'ti ti-clock'],
  'helpdesk.delete-ticket-time.v1': ['Süre silindi', 'ti ti-clock-x'],
  'helpdesk.set-ticket-project.v1': ['Proje bağlantısı değişti', 'ti ti-folder'],
  'helpdesk.record-survey.v1': ['Memnuniyet puanı yazıldı', 'ti ti-mood-smile'],
})
const LABELS: Readonly<Record<string, string>> = translated({ subject: 'Konu', description: 'Açıklama', channel: 'Kanal', partnerId: 'Müşteri', requesterName: 'Talep eden', requesterEmail: 'Talep edenin e-postası', categoryId: 'Kategori', priority: 'Öncelik', teamId: 'Ekip', assigneeId: 'Atanan', tags: 'Etiketler', relatedTicketId: 'İlişkili bilet' })

export function ticketExtraQueryHandlers(t: HelpdeskTables) {
  async function assertReadable(id: string, ctx: Parameters<typeof visibleTicket>[0]) {
    const row = await t.tickets.findOne({ id })
    if (!row || !(await visibleTicket(ctx, t))(row)) throw new NotFoundError(__('Bilet bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, TicketTimelineItem[]> = {
    query: GetTicketTimeline,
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
    query: GetTicketCustomFields,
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
