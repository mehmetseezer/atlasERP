/** Vardiya atamaları: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetShiftAssignmentTimeline, type ShiftAssignmentTimelineItem } from '../contracts/index.ts'
import { visibleShiftAssignment, type ShiftAssignmentRow } from './shift-assignment.ts'
import type { PeopleTables } from './rows.ts'

const READ = { permission: 'hr.shift-assignment.read' } as const
const RESOURCE = 'hr.shift-assignment'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = {
  'hr.create-shift-assignment.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'hr.update-shift-assignment.v1': ['Düzenlendi', 'ti ti-pencil'],
}
const LABELS: Readonly<Record<string, string>> = { employeeId: 'Personel', shiftId: 'Vardiya', startDate: 'Başlangıç', endDate: 'Bitiş (dahil)', plannedByUserId: 'Planlayan', notes: 'Not' }

export function shiftAssignmentExtraQueryHandlers(people: PeopleTables, table: ScopedTable<ShiftAssignmentRow>) {
  async function assertReadable(id: string, ctx: Parameters<typeof visibleShiftAssignment>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleShiftAssignment(ctx, people))(row)) throw new NotFoundError('Vardiya ataması bulunamadı.')
  }
  const timeline: QueryHandlerRegistration<{ id: string }, ShiftAssignmentTimelineItem[]> = {
    query: GetShiftAssignmentTimeline,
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
