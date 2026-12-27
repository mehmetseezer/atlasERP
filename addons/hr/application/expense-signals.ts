/**
 * Masraf talepleri: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import { sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { type ExpenseDto } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type ExpenseSignal = 'create' | 'update' | 'submit' | 'approve' | 'reject' | 'pay' | 'cancel'

/** İşlemi yapan kullanıcıya bildirim gitmez (Core); boş alıcı atlanır. */
async function notify(ctx: HandlerContext, to: ReadonlyArray<string | null>, kind: string, title: string, record: ExpenseDto): Promise<void> {
  const users = [...new Set(to.filter((id): id is string => !!id))]
  if (users.length)
    await ctx.notifications.notify(users, {
      kind,
      title,
      body: [record.number, record.subject].filter(Boolean).join(' · '),
      link: `/hr/expenses/${record.id}`,
      resource: { type: 'hr.expense', id: record.id },
    })
}

export async function signalExpense(ctx: HandlerContext, on: ExpenseSignal, after: ExpenseDto, _before?: ExpenseDto): Promise<void> {
  if (on === 'submit') await notify(ctx, [after.approverUserId], 'hr.expense-requested', sourceText('Onayınızı bekleyen masraf talebi'), after)
}
