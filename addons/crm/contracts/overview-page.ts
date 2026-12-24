/** CRM panosu sayfası (üreten: atlas make:page). */
import { defineQuery, type PageData } from '@atlas/sdk'

/** İzin: crm.overview-page.read. Kaynakların kendi izinleri ayrıca denetlenir; görülemeyen kaynak null döner. */
export const ReadOverviewPage = defineQuery<Record<string, never>, PageData>('crm.read-overview-page.v1')
