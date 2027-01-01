/** Kayıtların iş kuralları: builder'ın ürettiği komutlar yazmadan önce, yazınca ve durum değişirken buraya sorar. */
import { ValidationError, __ } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'

export interface RecordRules<I, R> {
  /** Girdiyi denetler; kayda ayrıca yazılacak kolonları döner. Burada tablo değiştirilmez. */
  write?(input: I, ctx: HandlerContext, before?: R): Promise<Partial<R>>
  /** Kayıt yazıldıktan sonra bağlı kayıtları günceller; satırda değişen kolonları döner. */
  saved?(row: R, ctx: HandlerContext, before?: R): Promise<Partial<R>>
  /** Silmeyi engelleyen bir şey varsa hata verir. */
  remove?(row: R, ctx: HandlerContext): Promise<void>
  /** Düğmeye basılınca, durum yazılmadan önce; durumla birlikte yazılacak kolonları döner. */
  step?(id: string, row: R, ctx: HandlerContext, asked: Partial<R>): Promise<Partial<R>>
  /** Durum yazıldıktan sonra; satırda değişen kolonları döner. */
  stepped?(id: string, row: R, ctx: HandlerContext, before: R): Promise<Partial<R>>
}

export const invalid = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])
