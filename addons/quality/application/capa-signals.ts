/**
 * DÖF kayıtları: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import { sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { CapaClosedV1, type CapaDto } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type CapaSignal = 'create' | 'update' | 'analyze' | 'act' | 'verify' | 'close' | 'reopen'

/** İşlemi yapan kullanıcıya bildirim gitmez (Core); boş alıcı atlanır. */
async function notify(ctx: HandlerContext, to: ReadonlyArray<string | null>, kind: string, title: string, record: CapaDto): Promise<void> {
  const users = [...new Set(to.filter((id): id is string => !!id))]
  if (users.length)
    await ctx.notifications.notify(users, {
      kind,
      title,
      body: [record.number, record.subject].filter(Boolean).join(' · '),
      link: `/quality/capas/${record.id}`,
      resource: { type: 'quality.capa', id: record.id },
    })
}

export async function signalCapa(ctx: HandlerContext, on: CapaSignal, after: CapaDto, before?: CapaDto): Promise<void> {
  if (on === 'close')
    ctx.publish(CapaClosedV1, { capaId: after.id, number: after.number, type: after.type, ...(after.rootCause ? { rootCause: after.rootCause } : {}) }, { aggregateId: after.id })
  if (on === 'create') await notify(ctx, [after.ownerId], 'quality.capa-assigned', sourceText('Size DÖF atandı'), after)
  if (before && before.ownerId !== after.ownerId) await notify(ctx, [before.ownerId, after.ownerId], 'quality.capa-reassigned', sourceText('DÖF sorumlusu değişti'), after)
}
