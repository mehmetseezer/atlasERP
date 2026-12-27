/** Ücret tanımları: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetContractCustomFields, GetContractTimeline, type ContractTimelineItem } from '../contracts/index.ts'
import { type ContractRow } from './contract.ts'

const READ = { permission: 'payroll.contract.read' } as const
const RESOURCE = 'payroll.contract'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'payroll.create-contract.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'payroll.update-contract.v1': ['Düzenlendi', 'ti ti-pencil'],
})
const LABELS: Readonly<Record<string, string>> = translated({ employeeId: 'Personel', validFrom: 'Geçerlilik başlangıcı', isMinimumWage: 'Asgari ücretli', wageType: 'Ücret türü', wagePeriod: 'Ücret dönemi', amount: 'Ücret (TL)', sgkStatus: 'SGK durumu', incentiveId: 'SGK teşviki', disabilityDegree: 'Engellilik derecesi', besRate: 'BES kesintisi (%)', openingTaxBase: 'Yıl içi devreden vergi matrahı (TL)', notes: 'Not' })

export function contractExtraQueryHandlers(table: ScopedTable<ContractRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Ücret tanımı bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, ContractTimelineItem[]> = {
    query: GetContractTimeline,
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
    query: GetContractCustomFields,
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
