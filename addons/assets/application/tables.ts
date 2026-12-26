import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). Üreten: atlas module:new */
import type { AssetClassRow } from './asset-class.ts'
import type { LocationRow } from './location.ts'
import type { AssetRow } from './asset.ts'
import type { DepreciationRunRow } from './depreciation-run.ts'
import type { DisposalRow } from './disposal.ts'
import type { PendingAcquisitionRow } from './pending-acquisition.ts'
import type { SettingsRow } from './settings.ts'
import type { AssetEventRow, DepreciationLineRow } from './rows.ts'
import type { CountLineRow } from './count-lines.ts'
import type { ImprovementRow } from './improvement.ts'
import type { RevaluationRow } from './value-rows.ts'
import type { TransferRow } from './transfer.ts'
import type { TransferLineRow } from './transfer-line.ts'
import type { CountRow } from './value-rows.ts'
// atlas:row-imports

export interface AssetsTables {
  classes: ScopedTable<AssetClassRow>
  locations: ScopedTable<LocationRow>
  assets: ScopedTable<AssetRow>
  depreciationRuns: ScopedTable<DepreciationRunRow>
  disposals: ScopedTable<DisposalRow>
  pendingAcquisitions: ScopedTable<PendingAcquisitionRow>
  settings: ScopedTable<SettingsRow>
  depreciationLines: ScopedTable<DepreciationLineRow>
  improvements: ScopedTable<ImprovementRow>
  revaluations: ScopedTable<RevaluationRow>
  transfers: ScopedTable<TransferRow>
  transferLines: ScopedTable<TransferLineRow>
  counts: ScopedTable<CountRow>
  events: ScopedTable<AssetEventRow>
  countLines: ScopedTable<CountLineRow>
  // atlas:table-types
}
