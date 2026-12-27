/** Makaleler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'

export interface ArticleDto {
  readonly id: string
  readonly number: string
  readonly title: string
  readonly categoryId: string | null
  readonly body: string
  readonly isPublic: boolean
  /** Bilet yanıtına kaç kez eklendi */
  readonly helpfulCount: number
  readonly status: ArticleStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ArticleInput {
  readonly title: string
  readonly categoryId?: string
  readonly body: string
  readonly isPublic?: boolean
}

/** İzin: helpdesk.article.read */
export const ListArticles = defineQuery<Record<string, never>, ArticleDto[]>('helpdesk.list-articles.v1')
/** İzin: helpdesk.article.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageArticles = defineQuery<{ readonly grid: PageRequest }, PageResult<ArticleDto>>('helpdesk.page-articles.v1')
/** İzin: helpdesk.article.read */
export const GetArticle = defineQuery<{ readonly id: string }, ArticleDto>('helpdesk.get-article.v1')
/** İzin: helpdesk.article.create */
export const CreateArticle = defineCommand<ArticleInput, ArticleDto>('helpdesk.create-article.v1')
/** İzin: helpdesk.article.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateArticle = defineCommand<
  ArticleInput & { readonly id: string; readonly version: number },
  ArticleDto
>('helpdesk.update-article.v1')
/** İzin: helpdesk.article.delete */
export const DeleteArticle = defineCommand<{ readonly id: string }, void>('helpdesk.delete-article.v1')

export type ArticleStatus = 'draft' | 'published' | 'archived'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const ArticleMachine = translated({
  initial: 'draft',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['draft', 'published'],
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'published', label: 'Yayında', tone: 'success' },
    { id: 'archived', label: 'Arşivde', aside: true },
  ],
  transitions: [
    { id: 'publish', label: 'Yayımla', from: ['draft', 'archived'], to: 'published', group: 'Süreç' },
    { id: 'archive', label: 'Arşivle', from: ['draft', 'published'], to: 'archived', group: 'Süreç' },
  ],
} as const satisfies {
  initial: ArticleStatus
  editable: readonly ArticleStatus[]
  states: ReadonlyArray<{ id: ArticleStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly ArticleStatus[]; to: ArticleStatus; group: string }>
})

/** İzin: helpdesk.article.publish. Yayımla: draft | archived → published */
export const PublishArticle = defineCommand<{ readonly id: string; readonly version: number }, ArticleDto>(
  'helpdesk.publish-article.v1'
)

/** İzin: helpdesk.article.archive. Arşivle: draft | published → archived */
export const ArchiveArticle = defineCommand<{ readonly id: string; readonly version: number }, ArticleDto>(
  'helpdesk.archive-article.v1'
)
export interface ArticleTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: helpdesk.article.read. Kaydın geçmişi, en yeni önce. */
export const GetArticleTimeline = defineQuery<{ readonly id: string }, ArticleTimelineItem[]>('helpdesk.get-article-timeline.v1')
