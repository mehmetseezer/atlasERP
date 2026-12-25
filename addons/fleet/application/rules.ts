/** Kaydın iş kuralları: builder'ın ürettiği komutlar yazmadan önce, yazınca ve silerken buraya sorar. */
import type { HandlerContext } from '@atlas/sdk'

export interface RecordRules<I, R> {
  /** Girdiyi denetler; kayda ayrıca yazılacak kolonları döner. Burada tablo değiştirilmez. */
  write(input: I, ctx: HandlerContext, before?: R): Promise<Partial<R>>
  /** Kayıt yazıldıktan sonra bağlı kayıtları günceller; satırda değişen kolonları döner. */
  saved?(row: R, ctx: HandlerContext, before?: R): Promise<Partial<R>>
  /** Silmeyi engelleyen bir şey varsa hata verir. */
  remove?(row: R, ctx: HandlerContext): Promise<void>
  removed?(row: R, ctx: HandlerContext): Promise<void>
}
