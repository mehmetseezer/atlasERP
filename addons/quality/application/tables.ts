import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). Üreten: atlas module:new */
import type { SettingsRow } from './settings.ts'
import type { NcrTypeRow } from './ncr-type.ts'
import type { AqlTableRow } from './aql-table.ts'
import type { AqlTableLineRow } from './aql-table-line.ts'
import type { InstrumentRow } from './instrument.ts'
import type { PlanRow } from './plan.ts'
import type { PlanLineRow } from './plan-line.ts'
import type { InspectionRow } from './inspection.ts'
import type { CapaRow } from './capa.ts'
import type { CapaActionRow } from './capa-action.ts'
import type { NcrRow } from './ncr.ts'
// atlas:row-imports

export interface QualityTables {
  settings: ScopedTable<SettingsRow>
  ncrTypes: ScopedTable<NcrTypeRow>
  aqlTables: ScopedTable<AqlTableRow>
  aqlTableLines: ScopedTable<AqlTableLineRow>
  instruments: ScopedTable<InstrumentRow>
  plans: ScopedTable<PlanRow>
  planLines: ScopedTable<PlanLineRow>
  inspections: ScopedTable<InspectionRow>
  capas: ScopedTable<CapaRow>
  capaActions: ScopedTable<CapaActionRow>
  ncrs: ScopedTable<NcrRow>
  // atlas:table-types
}
