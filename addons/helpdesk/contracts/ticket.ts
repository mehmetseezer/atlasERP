/** Biletler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import {
  defineCommand,
  definePanelSlot,
  defineQuery,
  type CustomFieldDefinition,
  type CustomFieldValues,
  type PageRequest,
  type PageResult,
  type StateTone,
} from '@atlas/sdk'

/** Kanal seçenekleri */
export const TicketChannelOptions = translated([
  { value: 'email', label: 'E-posta' },
  { value: 'phone', label: 'Telefon' },
  { value: 'portal', label: 'Portal' },
  { value: 'web', label: 'Web formu' },
] as const)
export type TicketChannel = (typeof TicketChannelOptions)[number]['value']

/** Öncelik seçenekleri */
export const TicketPriorityOptions = translated([
  { value: 'low', label: 'Düşük' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'Yüksek' },
  { value: 'urgent', label: 'Acil' },
] as const)
export type TicketPriority = (typeof TicketPriorityOptions)[number]['value']

export interface TicketDto {
  readonly id: string
  readonly number: string
  readonly subject: string
  readonly description: string
  readonly channel: TicketChannel
  readonly partnerId: string | null
  readonly requesterName: string
  readonly requesterEmail: string
  readonly categoryId: string | null
  readonly priority: TicketPriority | null
  readonly teamId: string | null
  readonly assigneeId: string | null
  readonly tags: string
  readonly relatedTicketId: string | null
  readonly status: TicketStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TicketInput {
  readonly subject: string
  readonly description?: string
  readonly channel: TicketChannel
  readonly partnerId?: string
  readonly requesterName?: string
  readonly requesterEmail?: string
  readonly categoryId?: string
  readonly priority?: TicketPriority
  readonly teamId?: string
  readonly assigneeId?: string
  readonly tags?: string
  readonly relatedTicketId?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: helpdesk.ticket.read */
export const ListTickets = defineQuery<Record<string, never>, TicketDto[]>('helpdesk.list-tickets.v1')
/** Menüdeki hazır listeler: tümü, bana atanan, ekiplerim, atanmamış */
export type TicketListName = 'all' | 'mine' | 'team' | 'unassigned'
/** İzin: helpdesk.ticket.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageTickets = defineQuery<{ readonly list: TicketListName; readonly grid: PageRequest }, PageResult<TicketDto>>(
  'helpdesk.page-tickets.v1'
)
/** İzin: helpdesk.ticket.read */
export const GetTicket = defineQuery<{ readonly id: string }, TicketDto>('helpdesk.get-ticket.v1')
/** İzin: helpdesk.ticket.create */
export const CreateTicket = defineCommand<TicketInput, TicketDto>('helpdesk.create-ticket.v1')
/** İzin: helpdesk.ticket.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateTicket = defineCommand<
  TicketInput & { readonly id: string; readonly version: number },
  TicketDto
>('helpdesk.update-ticket.v1')
/** İzin: helpdesk.ticket.delete */
export const DeleteTicket = defineCommand<{ readonly id: string }, void>('helpdesk.delete-ticket.v1')

export type TicketStatus = 'new' | 'open' | 'pending_customer' | 'resolved' | 'closed' | 'cancelled'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const TicketMachine = translated({
  initial: 'new',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['new', 'open', 'pending_customer', 'resolved'],
  states: [
    { id: 'new', label: 'Yeni', tone: 'info' },
    { id: 'open', label: 'Açık', tone: 'info' },
    { id: 'pending_customer', label: 'Müşteri bekleniyor', tone: 'warning', aside: true },
    { id: 'resolved', label: 'Çözüldü', tone: 'success' },
    { id: 'closed', label: 'Kapandı' },
    { id: 'cancelled', label: 'İptal', aside: true },
  ],
  transitions: [
    { id: 'take', label: 'Üstlen', from: ['new'], to: 'open', group: 'Süreç' },
    { id: 'wait', label: 'Müşteri bekleniyor', from: ['new', 'open'], to: 'pending_customer', group: 'Süreç' },
    { id: 'resume', label: 'Devam et', from: ['pending_customer'], to: 'open', group: 'Süreç' },
    { id: 'resolve', label: 'Çözüldü', from: ['new', 'open', 'pending_customer'], to: 'resolved', group: 'Süreç' },
    { id: 'reopen', label: 'Yeniden aç', from: ['resolved'], to: 'open', group: 'Süreç' },
    { id: 'close', label: 'Kapat', from: ['resolved'], to: 'closed', group: 'Süreç' },
    { id: 'cancel', label: 'İptal et', from: ['new', 'open', 'pending_customer'], to: 'cancelled', group: 'Süreç' },
  ],
} as const satisfies {
  initial: TicketStatus
  editable: readonly TicketStatus[]
  states: ReadonlyArray<{ id: TicketStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly TicketStatus[]; to: TicketStatus; group: string }>
})

/** İzin: helpdesk.ticket.take. Üstlen: new → open */
export const TakeTicket = defineCommand<{ readonly id: string; readonly version: number }, TicketDto>(
  'helpdesk.take-ticket.v1'
)

/** İzin: helpdesk.ticket.wait. Müşteri bekleniyor: new | open → pending_customer */
export const WaitTicket = defineCommand<{ readonly id: string; readonly version: number }, TicketDto>(
  'helpdesk.wait-ticket.v1'
)

/** İzin: helpdesk.ticket.resume. Devam et: pending_customer → open */
export const ResumeTicket = defineCommand<{ readonly id: string; readonly version: number }, TicketDto>(
  'helpdesk.resume-ticket.v1'
)

/** İzin: helpdesk.ticket.resolve. Çözüldü: new | open | pending_customer → resolved */
export const ResolveTicket = defineCommand<{ readonly id: string; readonly version: number }, TicketDto>(
  'helpdesk.resolve-ticket.v1'
)

/** İzin: helpdesk.ticket.reopen. Yeniden aç: resolved → open */
export const ReopenTicket = defineCommand<{ readonly id: string; readonly version: number }, TicketDto>(
  'helpdesk.reopen-ticket.v1'
)

/** İzin: helpdesk.ticket.close. Kapat: resolved → closed */
export const CloseTicket = defineCommand<{ readonly id: string; readonly version: number }, TicketDto>(
  'helpdesk.close-ticket.v1'
)

/** İzin: helpdesk.ticket.cancel. İptal et: new | open | pending_customer → cancelled */
export const CancelTicket = defineCommand<{ readonly id: string; readonly version: number }, TicketDto>(
  'helpdesk.cancel-ticket.v1'
)
/** İzin: helpdesk.ticket.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListTicketLinkChoices = defineQuery<
  { readonly source: 'contactsPartner' | 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('helpdesk.list-ticket-link-choices.v1')
/** Bilet ekranında başka modüllerin paneli. */
export const TicketPanel = definePanelSlot<{ readonly ticketId: string; readonly status: string }>(
  'helpdesk.ticket-panel'
)
export interface TicketTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: helpdesk.ticket.read. Kaydın geçmişi, en yeni önce. */
export const GetTicketTimeline = defineQuery<{ readonly id: string }, TicketTimelineItem[]>('helpdesk.get-ticket-timeline.v1')
/** İzin: helpdesk.ticket.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetTicketCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'helpdesk.get-ticket-custom-fields.v1'
)
