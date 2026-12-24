/** Sabit kıymet panosu sayfasının kaynakları kendi modüllerinin sorgularıyla okunur (üreten: atlas make:page). */
import { readPage, type PageData, type QueryBus, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListAssets, ListClasses, ListDepreciationRuns, ListPendingAcquisitions, ReadOverviewPage } from '../../contracts/index.ts'

export const overviewPageQueryHandler = (bus: () => QueryBus): QueryHandlerRegistration<Record<string, never>, PageData> => ({
  query: ReadOverviewPage,
  access: { permission: 'assets.overview-page.read' },
  handle: () =>
    readPage({
      asset: () => bus().ask(ListAssets, {}),
      'asset-class': () => bus().ask(ListClasses, {}),
      'depreciation-run': () => bus().ask(ListDepreciationRuns, {}),
      'pending-acquisition': () => bus().ask(ListPendingAcquisitions, {}),
    }),
})
