/** Sabit kıymet panosu sayfası (üreten: atlas make:page). */
import { defineQuery, type PageData } from '@atlas/sdk'

/** İzin: assets.overview-page.read. Kaynakların kendi izinleri ayrıca denetlenir; görülemeyen kaynak null döner. */
export const ReadOverviewPage = defineQuery<Record<string, never>, PageData>('assets.read-overview-page.v1')
