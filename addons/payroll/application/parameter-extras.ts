/** Yasal parametreler: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetParameterTimeline, type ParameterTimelineItem } from '../contracts/index.ts'
import { type ParameterRow } from './parameter.ts'

const READ = { permission: 'payroll.parameter.read' } as const
const RESOURCE = 'payroll.parameter'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = {
  'payroll.create-parameter.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'payroll.update-parameter.v1': ['Düzenlendi', 'ti ti-pencil'],
}
const LABELS: Readonly<Record<string, string>> = { name: 'Parametre', validFrom: 'Geçerlilik başlangıcı', validTo: 'Geçerlilik bitişi', value: 'Değer', source: 'Dayanak' }

export function parameterExtraQueryHandlers(table: ScopedTable<ParameterRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError('Yasal parametre bulunamadı.')
  }
  const timeline: QueryHandlerRegistration<{ id: string }, ParameterTimelineItem[]> = {
    query: GetParameterTimeline,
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
          return { ...base, title: { comment: 'Yorum', note: 'Not', attachment: 'Dosya eklendi' }[e.kind], icon: 'ti ti-message', text: e.body ?? '' }
        const [title, icon] = ACTIONS[e.action ?? ''] ?? ['Güncellendi', 'ti ti-refresh']
        const changed = Object.keys(e.changes ?? {}).flatMap((name) => LABELS[name] ?? [])
        return { ...base, title, icon, text: changed.length ? `Değişen: ${changed.join(', ')}` : '' }
      })
    },
  }
  return [timeline]
}
