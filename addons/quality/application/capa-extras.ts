/** DÖF kayıtları: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetCapaCustomFields, GetCapaTimeline, type CapaTimelineItem } from '../contracts/index.ts'
import type { CapaRow } from './rows.ts'

const READ = { permission: 'quality.capa.read' } as const
const RESOURCE = 'quality.capa'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'quality.create-capa.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'quality.update-capa.v1': ['Düzenlendi', 'ti ti-pencil'],
  'quality.analyze-capa.v1': ['Analize başla', 'ti ti-arrow-right'],
  'quality.act-capa.v1': ['Aksiyona geç', 'ti ti-arrow-right'],
  'quality.verify-capa.v1': ['Doğrulamaya gönder', 'ti ti-arrow-right'],
  'quality.close-capa.v1': ['Etkili, kapat', 'ti ti-arrow-right'],
  'quality.reopen-capa.v1': ['Etkisiz, aksiyona dön', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ subject: 'Konu', type: 'Tür', ownerId: 'Sorumlu', dueOn: 'Termin', problem: 'Problem', analysisMethod: 'Analiz yöntemi', why1: '1. neden', why2: '2. neden', why3: '3. neden', why4: '4. neden', why5: '5. neden', causePeople: 'İnsan', causeMethod: 'Yöntem', causeMachine: 'Makine', causeMaterial: 'Malzeme', causeMeasurement: 'Ölçüm', causeEnvironment: 'Ortam', rootCause: 'Kök neden', checkOn: 'Etkinlik kontrol tarihi', effective: 'Etkinlik', checkNote: 'Etkinlik değerlendirmesi', closedOn: 'Kapanış tarihi' })

export function capaExtraQueryHandlers(table: ScopedTable<CapaRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('DÖF bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, CapaTimelineItem[]> = {
    query: GetCapaTimeline,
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
    query: GetCapaCustomFields,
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
