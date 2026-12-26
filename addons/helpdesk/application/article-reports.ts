/**
 * Makaleler: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportArticles,
  type ArticleDto,
} from '../contracts/index.ts'
import { toArticle, type ArticleRow } from './article.ts'

const EXPORT = { permission: 'helpdesk.article.export' } as const

export function articleReportQueryHandlers(table: ScopedTable<ArticleRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, ArticleDto[]> = {
    query: ExportArticles,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toArticle)
    },
  }
  return [all]
}
