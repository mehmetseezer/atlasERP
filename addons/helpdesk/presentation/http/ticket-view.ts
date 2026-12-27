/** Bilet ekranlarının ortak gösterimi: zaman, SLA durumu ve yazışma. */
import { __, translated } from '@atlas/kernel'
import type { TicketMessageDto, TicketSlaDto } from '../../contracts/index.ts'

export const when = (iso: string | null): string =>
  iso ? new Date(iso).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''

interface Badge {
  readonly text: string
  readonly variant: 'danger' | 'warning' | 'success' | 'neutral' | 'info'
}
/** Listedeki tek rozet: sıradaki hedef. İlk yanıt verilmediyse o, sonra çözüm. İptal edilen bilette hedef kalmaz. */
export function slaBadge(sla: TicketSlaDto | undefined, status: string, now = new Date()): Badge | null {
  if (!sla?.policyName || status === 'cancelled') return null
  if (sla.firstResponseBreached || sla.resolutionBreached) return { text: __('Süre aşıldı'), variant: 'danger' }
  if (sla.resolvedAt) return { text: __('Süresinde'), variant: 'success' }
  if (sla.paused) return { text: __('Duraklatıldı'), variant: 'neutral' }
  const due = sla.firstRespondedAt ? sla.resolutionDue : sla.firstResponseDue
  if (!due) return null
  if (due < now.toISOString()) return { text: __('Süre aşıldı'), variant: 'danger' }
  return { text: when(due), variant: Date.parse(due) - now.getTime() < 3_600_000 ? 'warning' : 'info' }
}

/** Kayıt bandındaki hedefler */
export function slaFigures(sla: TicketSlaDto | undefined) {
  if (!sla?.policyName) return []
  const figure = (label: string, due: string | null, doneAt: string | null, done: string, breached: boolean) => ({
    label,
    value: when(due) || '—',
    sub: [doneAt ? `${done}: ${when(doneAt)}` : sla.paused ? __('Süre duraklatıldı') : '', breached || (!doneAt && !sla.paused && due && due < new Date().toISOString()) ? __('Süre aşıldı') : ''].filter(Boolean).join(' · '),
  })
  return [
    figure(__('İlk yanıt hedefi'), sla.firstResponseDue, sla.firstRespondedAt, __('Yanıtlandı'), sla.firstResponseBreached),
    figure(__('Çözüm hedefi'), sla.resolutionDue, sla.resolvedAt, __('Tamamlandı'), sla.resolutionBreached),
  ]
}

const AUTHORS = translated({ customer: 'Müşteri', agent: 'Temsilci', system: 'Sistem' } as const)
const DELIVERY: Readonly<Record<TicketMessageDto['delivery'], Badge | null>> = translated({
  none: null,
  queued: { text: 'Gönderiliyor', variant: 'neutral' },
  sent: { text: 'E-posta gönderildi', variant: 'success' },
  failed: { text: 'Gönderilemedi', variant: 'danger' },
})
export const messageView = (m: TicketMessageDto) => ({
  id: m.id,
  icon: m.isInternal ? 'ti ti-lock' : m.authorType === 'customer' ? 'ti ti-user' : 'ti ti-message-forward',
  author: m.authorName || m.authorEmail || AUTHORS[m.authorType],
  detail: [m.authorName ? m.authorEmail : '', AUTHORS[m.authorType]].filter(Boolean).join(' · '),
  time: when(m.createdAt),
  body: m.body,
  attachments: m.attachments.length ? __('Ekler (posta kutusunda): {attachments}', { attachments: m.attachments.join(', ') }) : '',
  internal: m.isInternal,
  delivery: DELIVERY[m.delivery],
  error: m.deliveryError,
  failed: m.delivery === 'failed',
})
