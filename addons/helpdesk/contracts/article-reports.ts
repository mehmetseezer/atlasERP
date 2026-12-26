/** Makaleler: dışa aktarma (üreten: atlas make:entity). */
import { defineQuery } from '@atlas/sdk'
import type { ArticleDto } from './article.ts'

/** İzin: helpdesk.article.export. Bütün kayıtlar. */
export const ExportArticles = defineQuery<Record<string, never>, ArticleDto[]>('helpdesk.export-articles.v1')
