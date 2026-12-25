/** Kaydın iş kuralları: builder'ın ürettiği komutlar yazmadan ve silmeden önce buraya sorar. */
import type { HandlerContext } from '@atlas/sdk'

export interface RecordRules<I, R> {
  /** Girdiyi denetler; kayda ayrıca yazılacak kolonları döner. */
  write(input: I, ctx: HandlerContext, before?: R): Promise<Partial<R>>
  /** Silmeyi engelleyen bir şey varsa hata verir. */
  remove?(row: R): Promise<void>
}
