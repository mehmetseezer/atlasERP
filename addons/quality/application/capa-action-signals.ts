/**
 * DÖF aksiyonları: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import { sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { type CapaActionDto } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type CapaActionSignal = 'create' | 'update' | 'complete' | 'reopen'

/** İşlemi yapan kullanıcıya bildirim gitmez (Core); boş alıcı atlanır. */
async function notify(ctx: HandlerContext, to: ReadonlyArray<string | null>, kind: string, title: string, record: CapaActionDto): Promise<void> {
  const users = [...new Set(to.filter((id): id is string => !!id))]
  if (users.length)
    await ctx.notifications.notify(users, {
      kind,
      title,
      body: record.subject,
      link: `/quality/capa-actions/${record.id}`,
      resource: { type: 'quality.capa-action', id: record.id },
    })
}

export async function signalCapaAction(ctx: HandlerContext, on: CapaActionSignal, after: CapaActionDto, _before?: CapaActionDto): Promise<void> {
  if (on === 'create') await notify(ctx, [after.ownerId], 'quality.capa-action-assigned', sourceText('Size DÖF aksiyonu atandı'), after)
}
