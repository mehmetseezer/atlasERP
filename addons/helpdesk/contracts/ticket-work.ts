/** Bilet birleştirme, harcanan süre, memnuniyet puanı ve makale önerisi sözleşmeleri. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { ArticleDto } from './article.ts'
import type { TicketDto } from './ticket.ts'

export interface TicketTimeDto {
  readonly id: string
  readonly userId: string
  readonly workDate: string
  readonly hours: string
  readonly description: string
  readonly billable: boolean
  readonly projectId: string | null
  /** Projedeki zaman kaydı; süre yalnızca bilette duruyorsa null */
  readonly projectEntryId: string | null
}
export interface TicketChoice {
  readonly id: string
  readonly number: string
  readonly subject: string
}
export interface TicketWorkDto {
  readonly mergedInto: TicketChoice | null
  readonly merged: readonly TicketChoice[]
  /** Birleştirilebileceği açık biletler: aynı müşteri ya da aynı e-posta */
  readonly mergeTargets: readonly TicketChoice[]
  /** project modülü kurulu ve etkin mi */
  readonly projectsReady: boolean
  readonly projectId: string | null
  /** Bağlanabilecek projeler; biletin müşterisininkiler önce */
  readonly projects: ReadonlyArray<{ readonly id: string; readonly label: string }>
  readonly entries: readonly TicketTimeDto[]
  readonly totalHours: string
  readonly surveySentAt: string | null
  readonly score: number | null
  readonly comment: string
  readonly answeredAt: string | null
}
/** İzin: helpdesk.ticket.read */
export const GetTicketWork = defineQuery<{ readonly ticketId: string }, TicketWorkDto>('helpdesk.get-ticket-work.v1')

/** İzin: helpdesk.ticket.merge. Yazışma ve süreler asıl bilete taşınır, bu bilet iptal olur; asıl bilet döner. */
export const MergeTicket = defineCommand<{ readonly id: string; readonly version: number; readonly targetId: string }, TicketDto>('helpdesk.merge-ticket.v1')

/** İzin: helpdesk.ticket.log-time. Boş proje bağlantıyı kaldırır; önceden yazılan süreler değişmez. */
export const SetTicketProject = defineCommand<{ readonly id: string; readonly projectId?: string }, void>('helpdesk.set-ticket-project.v1')

export interface TicketTimeInput {
  readonly id: string
  /** Verilmezse bugün */
  readonly workDate?: string
  readonly hours: string
  readonly description?: string
  /** Verilmezse faturalanabilir */
  readonly billable?: boolean
}
/** İzin: helpdesk.ticket.log-time. Kişi kendi süresini yazar; bilet projeye bağlıysa süre projeye de yazılır. */
export const LogTicketTime = defineCommand<TicketTimeInput, TicketTimeDto>('helpdesk.log-ticket-time.v1')
/** İzin: helpdesk.ticket.log-time. Kendi kaydını siler; projedeki taslak kaydı da silinir. */
export const DeleteTicketTime = defineCommand<{ readonly id: string; readonly entryId: string }, void>('helpdesk.delete-ticket-time.v1')

/** İzin: helpdesk.ticket.survey. Telefonla alınan puan; e-postayla gelen puan kendiliğinden yazılır. */
export const RecordSurvey = defineCommand<{ readonly id: string; readonly score: number; readonly comment?: string }, void>('helpdesk.record-survey.v1')

/** İzin: helpdesk.article.read. Bilete en çok uyan yayındaki makaleler. */
export const SuggestArticles = defineQuery<{ readonly ticketId: string }, ArticleDto[]>('helpdesk.suggest-articles.v1')

export type SatisfactionGroup = 'month' | 'assigneeId' | 'teamId' | 'categoryId'
export interface SatisfactionRow {
  /** Grubun kimliği; ay için YYYY-AA, boş alan için '' */
  readonly key: string
  readonly sent: number
  readonly answered: number
  /** Bir ondalıkla, örneğin 4,3; puan yoksa '' */
  readonly average: string
  /** 1'den 5'e puan sayıları */
  readonly scores: readonly number[]
}
export interface SatisfactionDto {
  readonly rows: readonly SatisfactionRow[]
  readonly total: SatisfactionRow
  readonly comments: ReadonlyArray<TicketChoice & { readonly score: number; readonly comment: string; readonly answeredAt: string }>
}
/** İzin: helpdesk.ticket.report. Dönem, anketin gönderildiği (elle yazılan puanda yazıldığı) güne bakar. */
export const ReportSatisfaction = defineQuery<{ readonly group: SatisfactionGroup; readonly from?: string; readonly to?: string }, SatisfactionDto>('helpdesk.report-satisfaction.v1')
