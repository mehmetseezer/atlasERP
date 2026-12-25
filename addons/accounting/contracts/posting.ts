/** Kaynak modül olaylarının işlenme kaydı (Modül Kitapçığı accounting, iş kuralları 4, 6 ve 7). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export type PostingStatusDto = 'posted' | 'failed' | 'skipped'

export interface PostingEventDto {
  readonly id: string
  readonly eventId: string
  /** ör. `finance.invoice-posted.v1` */
  readonly eventType: string
  readonly occurredAt: string
  readonly source: { readonly module: string; readonly type: string; readonly id: string; readonly no: string }
  /** Belge tarihi; iptal olayında ters kaydın tarihi */
  readonly date: string
  readonly status: PostingStatusDto
  /** `failed`: fişin neden oluşmadığı; `skipped`: neden kapsam dışı kaldığı */
  readonly error: string
  readonly entryId: string | null
  readonly attempts: number
  readonly version: number
}

/** İzin: accounting.entry.read. Yeniden eskiye */
export const ListPostingEvents = defineQuery<
  {
    readonly status?: PostingStatusDto
    readonly source?: { readonly module: string; readonly type: string; readonly id: string }
  },
  PostingEventDto[]
>('accounting.list-posting-events.v1')
/** İzin: accounting.entry.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PagePostingEvents = defineQuery<
  { readonly status: PostingStatusDto; readonly grid: PageRequest },
  PageResult<PostingEventDto>
>('accounting.page-posting-events.v1')
export const GetPostingEvent = defineQuery<{ readonly id: string }, PostingEventDto>('accounting.get-posting-event.v1')

export interface ReprocessResultDto {
  readonly posted: number
  readonly failed: number
  readonly skipped: number
}
/**
 * Fişi oluşmamış olayları oluş sırasıyla yeniden işler. `ids` verilmezse eşlenemeyen (`failed`) olayların tamamı;
 * verilirse kapsam dışı bırakılanlar da işlenir. İzin: accounting.mapping.manage
 */
export const ReprocessPostingEvents = defineCommand<{ readonly ids?: readonly string[] }, ReprocessResultDto>(
  'accounting.reprocess-posting-events.v1'
)
/** Eşlenemeyen olayı kapsam dışı bırakır (ör. muhasebeye elle işlenmiş belge). İzin: accounting.mapping.manage */
export const SkipPostingEvent = defineCommand<
  { readonly id: string; readonly version: number; readonly reason: string },
  PostingEventDto
>('accounting.skip-posting-event.v1')
