/** Belge zorunlulukları: bağlı kayıtların varlık denetimi (üreten: atlas make:entity). */
import type { DocumentRequirementRefs } from '../../application/document-requirement.ts'
import type { HrTables } from '../../application/tables.ts'

export const documentRequirementRefs = (t: Pick<HrTables, 'documentTypes' | 'positions'>): DocumentRequirementRefs => ({
  typeId: (id) => t.documentTypes.findOne({ id }),
  positionId: (id) => t.positions.findOne({ id }),
})
