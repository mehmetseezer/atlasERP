import type { RegisterContext } from '@atlas/sdk'
import type { AssetsTables } from '../application/tables.ts'
import type { AssetClassRow } from '../application/asset-class.ts'
import type { LocationRow } from '../application/location.ts'
import type { AssetRow } from '../application/asset.ts'
import type { DepreciationRunRow } from '../application/depreciation-run.ts'
import type { DisposalRow } from '../application/disposal.ts'
import type { PendingAcquisitionRow } from '../application/pending-acquisition.ts'
import type { SettingsRow } from '../application/settings.ts'
import type { AssetEventRow, DepreciationLineRow } from '../application/rows.ts'
import type { CountLineRow } from '../application/count-lines.ts'
import type { ImprovementRow } from '../application/improvement.ts'
import type { RevaluationRow } from '../application/value-rows.ts'
import type { TransferRow } from '../application/transfer.ts'
import type { TransferLineRow } from '../application/transfer-line.ts'
import type { CountRow } from '../application/value-rows.ts'
// atlas:row-imports

export function assetsTables(data: RegisterContext['data']): AssetsTables {
  return {
    classes: data.table<AssetClassRow>('assets_classes'),
    locations: data.table<LocationRow>('assets_locations'),
    assets: data.table<AssetRow>('assets_assets'),
    depreciationRuns: data.table<DepreciationRunRow>('assets_depreciation_runs'),
    disposals: data.table<DisposalRow>('assets_disposals'),
    pendingAcquisitions: data.table<PendingAcquisitionRow>('assets_pending_acquisitions'),
    settings: data.table<SettingsRow>('assets_settings'),
    depreciationLines: data.table<DepreciationLineRow>('assets_depreciation_lines'),
    improvements: data.table<ImprovementRow>('assets_improvements'),
    revaluations: data.table<RevaluationRow>('assets_revaluations'),
    transfers: data.table<TransferRow>('assets_transfers'),
    transferLines: data.table<TransferLineRow>('assets_transfer_lines'),
    counts: data.table<CountRow>('assets_counts'),
    events: data.table<AssetEventRow>('assets_events'),
    countLines: data.table<CountLineRow>('assets_count_lines'),
    // atlas:tables
  }
}
