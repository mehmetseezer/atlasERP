/**
 * Aktiviteler: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import { sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { type ActivityDto } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type ActivitySignal = 'create' | 'update' | 'complete'

/** İşlemi yapan kullanıcıya bildirim gitmez (Core); boş alıcı atlanır. */
async function notify(ctx: HandlerContext, to: ReadonlyArray<string | null>, kind: string, title: string, record: ActivityDto): Promise<void> {
  const users = [...new Set(to.filter((id): id is string => !!id))]
  if (users.length)
    await ctx.notifications.notify(users, {
      kind,
      title,
      body: record.subject,
      link: `/crm/activities/${record.id}`,
      resource: { type: 'crm.activity', id: record.id },
    })
}

export async function signalActivity(ctx: HandlerContext, on: ActivitySignal, after: ActivityDto, _before?: ActivityDto): Promise<void> {
  if (on === 'create') await notify(ctx, [after.ownerId], 'crm.activity-assigned', sourceText('Size yeni aktivite atandı'), after)
}
