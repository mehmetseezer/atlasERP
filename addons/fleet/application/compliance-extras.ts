/** Yasal takip: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetComplianceTimeline, type ComplianceTimelineItem } from '../contracts/index.ts'
import { visibleCompliance, type ComplianceRow } from './compliance.ts'

const READ = { permission: 'fleet.compliance.read' } as const
const RESOURCE = 'fleet.compliance'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'fleet.create-compliance.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'fleet.update-compliance.v1': ['Düzenlendi', 'ti ti-pencil'],
})
const LABELS: Readonly<Record<string, string>> = translated({ vehicleId: 'Araç', driverUserId: 'Sürücünün kullanıcısı', type: 'Tür', validFrom: 'Başlangıç', validTo: 'Bitiş (MTV: son ödeme)', policyNo: 'Poliçe no', insurer: 'Sigorta şirketi', amount: 'Tutar (TL)', paidOn: 'Ödeme tarihi', remindedDays: 'Son hatırlatma (gün kala)', notes: 'Notlar' })

export function complianceExtraQueryHandlers(table: ScopedTable<ComplianceRow>) {
  async function assertReadable(id: string, ctx: Parameters<typeof visibleCompliance>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleCompliance(ctx))(row)) throw new NotFoundError(__('Yasal takip bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, ComplianceTimelineItem[]> = {
    query: GetComplianceTimeline,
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
