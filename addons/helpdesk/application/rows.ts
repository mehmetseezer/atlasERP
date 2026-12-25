/** Elle yazılan tabloların satırları ve kuralların kullandığı servisler. */
import type { WorkDay } from '../domain/sla.ts'

export type TicketRow = {
  id: string
  company_id: string
  number: string
  subject: string
  description: string
  channel: string
  partner_id: string | null
  requester_name: string
  requester_email: string
  category_id: string | null
  priority: string | null
  team_id: string | null
  assignee_id: string | null
  tags: string
  related_ticket_id: string | null
  /** Kaydı açan kullanıcı; e-postadan açılan bilette boş */
  created_by: string | null
  /** Biletin geldiği destek adresi; yanıt aynı adresten gider */
  mailbox_id: string | null
  status: string
  version: number
  created_at: string
  updated_at: string
}

export type MessageRow = {
  id: string
  company_id: string
  ticket_id: string
  /** customer | agent | system */
  author_type: string
  author_id: string | null
  author_name: string
  author_email: string
  body: string
  is_internal: number
  /** Ek dosyaların adları, satır satır; dosyanın kendisi saklanmaz */
  attachments: string
  email_message_id: string | null
  /** none | queued | sent | failed */
  delivery: string
  delivery_error: string
  created_at: string
}

export type ClockRow = {
  id: string
  company_id: string
  ticket_id: string
  policy_id: string | null
  partner_group_id: string | null
  started_at: string
  first_response_due: string | null
  first_response_warn_at: string | null
  first_responded_at: string | null
  first_response_warned: number
  first_response_breached: number
  resolution_due: string | null
  resolution_warn_at: string | null
  resolved_at: string | null
  resolution_warned: number
  resolution_breached: number
  paused_at: string | null
  /** Duraklamalarda geçen mesai süresi */
  paused_seconds: number
  closed_at: string | null
}

export type MailboxStateRow = {
  id: string
  company_id: string
  mailbox_id: string
  /** Kalınan yerin ait olduğu hesap; sunucu ya da kullanıcı değişirse baştan başlanır */
  account: string
  validity: string
  last_uid: number
  checked_at: string | null
  last_error: string
}

export interface ContactMatch {
  readonly partnerId: string
  readonly personName: string
}
/** Başka modüllerden okunanlar (infrastructure/adapters/services.ts bağlar) */
export interface HelpdeskServices {
  /** Çalışma günleri: hr kuruluysa şirket takvimi, değilse hafta içi */
  calendar(from: string, to: string): Promise<readonly WorkDay[]>
  /** O gün izinli kullanıcılar; hr kurulu değilse boş */
  absent(date: string): Promise<ReadonlySet<string>>
  /** Şirketin etkin kullanıcıları: kimlik → ad */
  colleagues(): Promise<ReadonlyMap<string, string>>
  /** Carinin grubu; cari görülemiyorsa null */
  groupOf(partnerId: string): Promise<string | null>
  contactByEmail(email: string): Promise<ContactMatch | null>
}
