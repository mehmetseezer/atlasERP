/**
 * Uygunsuzluklar: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import { sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { NcrOpenedV1, type NcrDto } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type NcrSignal = 'create' | 'update' | 'review' | 'disposition' | 'close'

/** İşlemi yapan kullanıcıya bildirim gitmez (Core); boş alıcı atlanır. */
async function notify(ctx: HandlerContext, to: ReadonlyArray<string | null>, kind: string, title: string, record: NcrDto): Promise<void> {
  const users = [...new Set(to.filter((id): id is string => !!id))]
  if (users.length)
    await ctx.notifications.notify(users, {
      kind,
      title,
      body: [record.number, record.subject].filter(Boolean).join(' · '),
      link: `/quality/ncrs/${record.id}`,
      resource: { type: 'quality.ncr', id: record.id },
    })
}

export async function signalNcr(ctx: HandlerContext, on: NcrSignal, after: NcrDto, before?: NcrDto): Promise<void> {
  if (on === 'create')
    ctx.publish(NcrOpenedV1, { ncrId: after.id, number: after.number, sourceType: after.sourceType, ...(after.sourceRef ? { sourceRef: after.sourceRef } : {}), ...(after.variantId !== null ? { variantId: after.variantId } : {}), ...(after.qty !== null ? { qty: after.qty } : {}), ...(after.supplierId !== null ? { supplierId: after.supplierId } : {}), severity: after.severity }, { aggregateId: after.id })
  if (on === 'create') await notify(ctx, [after.responsibleId], 'quality.ncr-assigned', sourceText('Size uygunsuzluk atandı'), after)
  if (before && before.responsibleId !== after.responsibleId) await notify(ctx, [before.responsibleId, after.responsibleId], 'quality.ncr-reassigned', sourceText('Uygunsuzluğun sorumlusu değişti'), after)
}
