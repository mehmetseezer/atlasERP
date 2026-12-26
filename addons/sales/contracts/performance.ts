/** Kâr marjı, satış ekipleri ve hedef gerçekleşmesi. Tutarlar şirket para birimindedir ve KDV hariçtir. */
import { defineQuery } from '@atlas/sdk'

export interface MarginDto {
  readonly cost: string
  readonly margin: string
  /** Marjın satışa oranı, yüzde metni; satış sıfırsa boş */
  readonly percent: string
}
export interface DocumentMarginDto {
  /** Maliyeti bilinmeyen satırda `margin` null */
  readonly lines: ReadonlyArray<{ readonly lineId: string; readonly margin: MarginDto | null }>
  /** Maliyeti bilinen satırların toplamı; hiçbiri bilinmiyorsa null */
  readonly total: MarginDto | null
  readonly missingCount: number
  /** Onaylı siparişte maliyet onay anında dondurulmuştur; taslakta güncel maliyettir */
  readonly frozen: boolean
}
/**
 * Teklif ya da siparişin kâr marjı. İzin: sales.quotation.read / sales.order.read. "Kâr marjını göster" ayarı kapalıysa ya da
 * kullanıcının product.cost.read izni yoksa null döner.
 */
export const GetDocumentMargin = defineQuery<{ readonly kind: 'quotation' | 'order'; readonly id: string }, DocumentMarginDto | null>(
  'sales.get-document-margin.v1'
)

export interface SalesTeamMembersDto {
  readonly teamId: string
  readonly code: string
  readonly name: string
  readonly leaderId: string | null
  readonly userIds: readonly string[]
}
/** Etkin satış ekipleri ve üyeleri. Oturum açmış her kullanıcıya açıktır: CRM de ekip görünürlüğünü buradan kurar. */
export const ListSalesTeamMembers = defineQuery<Record<string, never>, SalesTeamMembersDto[]>('sales.list-team-members.v1')

export interface MonthlyTargetDto {
  readonly scope: 'team' | 'user'
  readonly teamId: string | null
  readonly userId: string | null
  /** On iki ayın hedefi; hedefsiz ay "0" */
  readonly months: readonly string[]
}
/** İzin: sales.target.read. Yılın ekip ve kişi hedefleri. */
export const ListMonthlyTargets = defineQuery<{ readonly year: number }, MonthlyTargetDto[]>('sales.list-monthly-targets.v1')

export interface TargetPerformanceDto {
  readonly year: number
  readonly scope: 'team' | 'user'
  readonly rows: ReadonlyArray<{
    readonly key: string
    readonly label: string
    readonly months: ReadonlyArray<{ readonly month: number; readonly target: string; readonly actual: string }>
    readonly target: string
    readonly actual: string
    /** Gerçekleşme yüzdesi; hedef yoksa boş */
    readonly percent: string
  }>
}
/** İzin: sales.report.read. Onaylı ve tamamlanmış siparişlerin matrahı, hedefle ay ay karşılaştırılır. */
export const GetTargetPerformance = defineQuery<{ readonly year: number; readonly scope: 'team' | 'user' }, TargetPerformanceDto>(
  'sales.report-target-performance.v1'
)
