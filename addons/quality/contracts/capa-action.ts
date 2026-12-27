/** DÖF aksiyonları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'

export interface CapaActionDto {
  readonly id: string
  readonly subject: string
  readonly capaId: string
  readonly ownerId: string
  readonly dueOn: string
  readonly notes: string
  readonly doneOn: string | null
  readonly evidence: string
  readonly status: CapaActionStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface CapaActionInput {
  readonly subject: string
  readonly capaId: string
  readonly ownerId: string
  readonly dueOn: string
  readonly notes?: string
}

/** İzin: quality.capa-action.read */
export const ListCapaActions = defineQuery<Record<string, never>, CapaActionDto[]>('quality.list-capa-actions.v1')
/** İzin: quality.capa-action.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageCapaActions = defineQuery<{ readonly grid: PageRequest }, PageResult<CapaActionDto>>('quality.page-capa-actions.v1')
/** İzin: quality.capa-action.read */
export const GetCapaAction = defineQuery<{ readonly id: string }, CapaActionDto>('quality.get-capa-action.v1')
/** İzin: quality.capa-action.create */
export const CreateCapaAction = defineCommand<CapaActionInput, CapaActionDto>('quality.create-capa-action.v1')
/** İzin: quality.capa-action.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateCapaAction = defineCommand<
  CapaActionInput & { readonly id: string; readonly version: number },
  CapaActionDto
>('quality.update-capa-action.v1')
/** İzin: quality.capa-action.delete */
export const DeleteCapaAction = defineCommand<{ readonly id: string }, void>('quality.delete-capa-action.v1')

export type CapaActionStatus = 'open' | 'done'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const CapaActionMachine = translated({
  initial: 'open',
  states: [
    { id: 'open', label: 'Açık', tone: 'warning' },
    { id: 'done', label: 'Yapıldı', tone: 'success' },
  ],
  transitions: [
    { id: 'complete', label: 'Tamamla', from: ['open'], to: 'done', group: 'Süreç' },
    { id: 'reopen', label: 'Yeniden aç', from: ['done'], to: 'open', group: 'Süreç' },
  ],
} as const satisfies {
  initial: CapaActionStatus
  states: ReadonlyArray<{ id: CapaActionStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly CapaActionStatus[]; to: CapaActionStatus; group: string }>
})

/** İzin: quality.capa-action.complete. Tamamla: open → done */
export const CompleteCapaAction = defineCommand<{ readonly id: string; readonly version: number; readonly evidence: string }, CapaActionDto>(
  'quality.complete-capa-action.v1'
)

/** İzin: quality.capa-action.reopen. Yeniden aç: done → open */
export const ReopenCapaAction = defineCommand<{ readonly id: string; readonly version: number }, CapaActionDto>(
  'quality.reopen-capa-action.v1'
)
/** İzin: quality.capa-action.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListCapaActionLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('quality.list-capa-action-link-choices.v1')
export interface CapaActionTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: quality.capa-action.read. Kaydın geçmişi, en yeni önce. */
export const GetCapaActionTimeline = defineQuery<{ readonly id: string }, CapaActionTimelineItem[]>('quality.get-capa-action-timeline.v1')
