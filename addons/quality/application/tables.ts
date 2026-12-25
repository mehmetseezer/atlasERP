import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). Üreten: atlas module:new */
import type { SettingsRow } from './settings.ts'
import type { NcrTypeRow } from './ncr-type.ts'
import type { AqlTableLineRow, AqlTableRow, CapaActionRow, CapaRow, CharacteristicRow, InspectionRow, InstrumentRow, NcrRow, PlanLineRow, PlanRow, ResultRow } from './rows.ts'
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
  characteristics: ScopedTable<CharacteristicRow>
  results: ScopedTable<ResultRow>
  // atlas:table-types
}
