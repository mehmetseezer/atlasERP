import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import HelpdeskTicket from '../models/helpdesk_ticket.ts'
import HelpdeskStage from '../models/helpdesk_stage.ts'
import HelpdeskSla from '../models/helpdesk_sla.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import {
  isHelpdeskPriority,
  getHelpdeskPriorityMeta,
  HELPDESK_DEFAULT_STAGES,
  type HelpdeskPriority,
} from '../constants.ts'

export interface HelpdeskMetrics {
  total: number
  open: number
  urgent: number
  resolved: number
}

export class HelpdeskService {
  /**
   * 🔢 Benzersiz Bilet Kodu Üret (Örn: TCK-2026-0001)
   */
  async generateTicketCode(
    client?: Parameters<typeof generateSequence>[1]['client']
  ): Promise<string> {
    const year = new Date().getFullYear()
    return generateSequence(HelpdeskTicket, {
      prefix: 'TCK',
      year,
      padding: 4,
      column: 'code',
      client,
    })
  }

  /**
   * ⏱️ Önceliğe Göre Uygun SLA Politikasını Bul ve Bitiş Sürelerini Hesapla
   */
  async calculateSlaDeadlines(priorityInput: string | HelpdeskPriority): Promise<{
    sla: HelpdeskSla | null
    responseDeadline: DateTime
    resolveDeadline: DateTime
  }> {
    const priority = isHelpdeskPriority(priorityInput) ? priorityInput : 'medium'
    const priorityMeta = getHelpdeskPriorityMeta(priority)
    const sla = await HelpdeskSla.query().where('priority', priority).first()
    const now = DateTime.now()

    const responseHours = sla ? Number(sla.targetResponseHours) : priorityMeta.defaultResponseHours
    const resolveHours = sla ? Number(sla.targetResolveHours) : priorityMeta.defaultResolveHours

    return {
      sla,
      responseDeadline: now.plus({ hours: responseHours }),
      resolveDeadline: now.plus({ hours: resolveHours }),
    }
  }

  /**
   * 🎯 Varsayılan Başlangıç Aşamasını Getir (Yoksa otomatik başlatır)
   */
  async getDefaultStage(): Promise<HelpdeskStage> {
    let stage = await HelpdeskStage.query().orderBy('sequence', 'asc').first()
    if (!stage) {
      const initial = HELPDESK_DEFAULT_STAGES[0]
      stage = await HelpdeskStage.create({
        name: initial.name,
        sequence: initial.sequence,
        isCloseStage: initial.isCloseStage,
        color: initial.color,
      })
    }
    return stage
  }

  /**
   * 📊 İstatistik Özeti (Optimize Tekil SQL Agregasyonu — Şirket İzoleli)
   */
  async getMetrics(companyId?: number): Promise<HelpdeskMetrics> {
    const bindings: number[] = []
    const companyClause = companyId ? 'AND t.company_id = ?' : ''
    if (companyId) bindings.push(companyId)

    const result = await db.rawQuery(
      `
      SELECT
        COUNT(t.id) AS total,
        COUNT(CASE WHEN s.is_close_stage = 0 OR s.is_close_stage IS NULL THEN 1 END) AS open_count,
        COUNT(CASE WHEN t.priority = 'urgent' AND (s.is_close_stage = 0 OR s.is_close_stage IS NULL) THEN 1 END) AS urgent_count,
        COUNT(CASE WHEN s.is_close_stage = 1 THEN 1 END) AS resolved_count
      FROM helpdesk_tickets t
      LEFT JOIN helpdesk_stages s ON t.stage_id = s.id
      WHERE (t.lifecycle_status IS NULL OR t.lifecycle_status != 'merged')
        ${companyClause}
    `,
      bindings
    )

    const row = Array.isArray(result) ? result[0] : result.rows?.[0]

    return {
      total: Number(row?.total ?? 0),
      open: Number(row?.open_count ?? 0),
      urgent: Number(row?.urgent_count ?? 0),
      resolved: Number(row?.resolved_count ?? 0),
    }
  }

  /**
   * 🚨 SLA İhlali Tespiti ve Otomatik Eskalasyon Motoru (Odoo SLA Escalation Engine)
   * Yanıt süresi veya çözüm süresi aşılmış açık biletleri bularak:
   * 1. Önceliğini 'urgent' seviyesine yükseltir
   * 2. is_escalated = true ve escalated_at = now işaretler
   * 3. Çekirdek denetim kaydı (audit log) oluşturur
   */
  async checkAndEscalateSlaViolations(): Promise<{
    escalatedCount: number
    escalatedTickets: HelpdeskTicket[]
  }> {
    const now = DateTime.now()
    const openTickets = await HelpdeskTicket.query()
      .where('isEscalated', false)
      .whereNull('closedAt')
      .whereNull('resolvedAt')
      .preload('stage')

    const toEscalate: HelpdeskTicket[] = []

    for (const ticket of openTickets) {
      if (ticket.stage?.isCloseStage) continue

      const responseBreached = Boolean(
        ticket.responseDeadline && !ticket.respondedAt && ticket.responseDeadline < now
      )
      const resolveBreached = Boolean(
        ticket.resolveDeadline && !ticket.resolvedAt && ticket.resolveDeadline < now
      )

      if (responseBreached || resolveBreached) {
        ticket.isEscalated = true
        ticket.escalatedAt = now
        ticket.priority = 'urgent'
        await ticket.save()
        toEscalate.push(ticket)

        try {
          const { default: audit } = await import('../../../app/core/audit/audit_service.ts')
          await audit.log({
            module: 'helpdesk',
            action: 'SLA İhlali & Otomatik Eskalasyon',
            summary: `[${ticket.code}] numaralı bilet SLA süresini aştığı için otomatik olarak ACİL (Urgent) seviyesine yükseltildi.`,
            details: `Başlık: ${ticket.title}, İhlal Türü: ${responseBreached ? 'İlk Yanıt Süresi Aşımı' : 'Çözüm Süresi Aşımı'}`,
            entityType: 'helpdesk_ticket',
            entityId: ticket.id,
          })
        } catch {
          // audit log hatası işlemi engellemesin
        }
      }
    }

    return {
      escalatedCount: toEscalate.length,
      escalatedTickets: toEscalate,
    }
  }

  /**
   * 🎯 Odoo Helpdesk Bilet Otomatik Atama Motoru (Workload-based Round-Robin Assignment)
   * Ekip üyeleri arasında açık (çözülmemiş) bilet sayısı en az olana atama yapar.
   */
  async autoAssignTicket(
    ticketId: number,
    candidates: string[] | Array<{ id?: number; name: string }>
  ): Promise<{ ticket: HelpdeskTicket; assignedTo: string }> {
    const ticket = await HelpdeskTicket.find(ticketId)
    if (!ticket) {
      throw new Error('Destek bileti bulunamadı.')
    }

    if (!candidates || candidates.length === 0) {
      throw new Error('Atama yapılacak aday listesi boş olamaz.')
    }

    // Aday isimlerini normalize et
    const candidateNames: string[] = candidates.map((c) => (typeof c === 'string' ? c : c.name))

    // Açık bilet sayısını hesapla
    const openTicketsResult = await db.rawQuery(
      `SELECT t.assigned_to, COUNT(t.id) as count 
       FROM helpdesk_tickets t
       LEFT JOIN helpdesk_stages s ON t.stage_id = s.id
       WHERE t.assigned_to IN (${candidateNames.map(() => '?').join(',')}) 
         AND (s.is_close_stage = 0 OR s.is_close_stage IS NULL)
       GROUP BY t.assigned_to`,
      candidateNames
    )

    const rows = Array.isArray(openTicketsResult) ? openTicketsResult : openTicketsResult.rows || []
    const countMap: Record<string, number> = {}
    for (const r of rows) {
      if (r.assigned_to) {
        countMap[r.assigned_to] = Number(r.count)
      }
    }

    // En az iş yükü olan adayı seç
    let bestCandidate = candidateNames[0]
    let minLoad = countMap[bestCandidate] || 0

    for (const name of candidateNames) {
      const load = countMap[name] || 0
      if (load < minLoad) {
        minLoad = load
        bestCandidate = name
      }
    }

    ticket.assignedTo = bestCandidate
    await ticket.save()

    return {
      ticket,
      assignedTo: bestCandidate,
    }
  }
}

const helpdeskService = new HelpdeskService()
export default helpdeskService
