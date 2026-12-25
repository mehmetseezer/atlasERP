/** Kategoriler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { CategoryRefs } from '../../application/category.ts'
import type { HelpdeskTables } from '../../application/tables.ts'

export const categoryRefs = (t: Pick<HelpdeskTables, 'categories' | 'teams'>): CategoryRefs => ({
  parentId: (id) => t.categories.findOne({ id }),
  defaultTeamId: (id) => t.teams.findOne({ id }),
})
