/** Yeniden değerlemeler: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { RevaluationRefs } from '../../application/revaluation.ts'
import type { AssetsTables } from '../../application/tables.ts'

export const revaluationRefs = (t: Pick<AssetsTables, 'classes'>): RevaluationRefs => ({
  classId: (id) => t.classes.findOne({ id }),
})
