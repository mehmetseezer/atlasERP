/** Masraf talepleri: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetExpenseCustomFields, GetExpenseTimeline, type ExpenseTimelineItem } from '../contracts/index.ts'
import { visibleExpense, type ExpenseRow } from './expense.ts'
import type { PeopleTables } from './rows.ts'

const READ = { permission: 'hr.expense.read' } as const
const RESOURCE = 'hr.expense'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'hr.create-expense.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'hr.update-expense.v1': ['Düzenlendi', 'ti ti-pencil'],
  'hr.submit-expense.v1': ['Onaya gönder', 'ti ti-arrow-right'],
  'hr.approve-expense.v1': ['Onayla', 'ti ti-arrow-right'],
  'hr.reject-expense.v1': ['Reddet', 'ti ti-arrow-right'],
  'hr.pay-expense.v1': ['Ödendi olarak işaretle', 'ti ti-arrow-right'],
  'hr.cancel-expense.v1': ['İptal et', 'ti ti-arrow-right'],
  'hr.apply-expense-event.v1': ['Olayla güncellendi', 'ti ti-activity'],
  'hr.apply-expense-approval.v1': ['Onay sonucu işlendi', 'ti ti-circle-check'],
})
const LABELS: Readonly<Record<string, string>> = translated({ employeeId: 'Personel', subject: 'Konu', approverUserId: 'Onaylayan', rejectReason: 'Ret nedeni', paymentNo: 'Ödeme fişi', notes: 'Açıklama', taxAmountTotal: 'KDV toplamı', amountTotal: 'Toplam' })

export function expenseExtraQueryHandlers(people: PeopleTables, table: ScopedTable<ExpenseRow>) {
  async function assertReadable(id: string, ctx: Parameters<typeof visibleExpense>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleExpense(ctx, people))(row)) throw new NotFoundError(__('Masraf talebi bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, ExpenseTimelineItem[]> = {
    query: GetExpenseTimeline,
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
    query: GetExpenseCustomFields,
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
