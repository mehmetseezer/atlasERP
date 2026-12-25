/** Kasalar ve ÖKC: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { RegisterRefs } from '../../application/register.ts'
import type { PosTables } from '../../application/tables.ts'

export const registerRefs = (t: Pick<PosTables, 'stores'>): RegisterRefs => ({
  storeId: (id) => t.stores.findOne({ id }),
})
