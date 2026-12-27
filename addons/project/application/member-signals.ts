/**
 * Ekip ve ücretler: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import { sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { type MemberDto } from '../contracts/index.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type MemberSignal = 'create' | 'update'

/** İşlemi yapan kullanıcıya bildirim gitmez (Core); boş alıcı atlanır. */
async function notify(ctx: HandlerContext, to: ReadonlyArray<string | null>, kind: string, title: string, record: MemberDto): Promise<void> {
  const users = [...new Set(to.filter((id): id is string => !!id))]
  if (users.length)
    await ctx.notifications.notify(users, {
      kind,
      title,
      body: record.role,
      link: `/project/members/${record.id}`,
      resource: { type: 'project.member', id: record.id },
    })
}

export async function signalMember(ctx: HandlerContext, on: MemberSignal, after: MemberDto, _before?: MemberDto): Promise<void> {
  if (on === 'create') await notify(ctx, [after.userId], 'project.member-added', sourceText('Bir proje ekibine eklendiniz'), after)
}
