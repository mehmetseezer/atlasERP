/** Makaleler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { ArticleRefs } from '../../application/article.ts'
import type { HelpdeskTables } from '../../application/tables.ts'

export const articleRefs = (t: Pick<HelpdeskTables, 'categories'>): ArticleRefs => ({
  categoryId: (id) => t.categories.findOne({ id }),
})
