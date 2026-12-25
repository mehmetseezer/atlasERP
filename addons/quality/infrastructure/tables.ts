import type { RegisterContext } from '@atlas/sdk'
import type { QualityTables } from '../application/tables.ts'
import type { SettingsRow } from '../application/settings.ts'
import type { NcrTypeRow } from '../application/ncr-type.ts'
import type { AqlTableLineRow, AqlTableRow, CapaActionRow, CapaRow, CharacteristicRow, InspectionRow, InstrumentRow, NcrRow, PlanLineRow, PlanRow, ResultRow } from '../application/rows.ts'
// atlas:row-imports

export function qualityTables(data: RegisterContext['data']): QualityTables {
  return {
    settings: data.table<SettingsRow>('quality_settings'),
    ncrTypes: data.table<NcrTypeRow>('quality_ncr_types'),
    aqlTables: data.table<AqlTableRow>('quality_aql_tables'),
    aqlTableLines: data.table<AqlTableLineRow>('quality_aql_table_lines'),
    instruments: data.table<InstrumentRow>('quality_instruments'),
    plans: data.table<PlanRow>('quality_plans'),
    planLines: data.table<PlanLineRow>('quality_plan_lines'),
    inspections: data.table<InspectionRow>('quality_inspections'),
    capas: data.table<CapaRow>('quality_capas'),
    capaActions: data.table<CapaActionRow>('quality_capa_actions'),
    ncrs: data.table<NcrRow>('quality_ncrs'),
    characteristics: data.table<CharacteristicRow>('quality_inspection_characteristics'),
    results: data.table<ResultRow>('quality_inspection_results'),
    // atlas:tables
  }
}
