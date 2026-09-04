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
  async generateTicketCode(client?: Parameters<typeof generateSequence>[1]['client']): Promise<string> {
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
   * 📊 İstatistik Özeti (Optimize Tekil SQL Agregasyonu)
   */
  async getMetrics(): Promise<HelpdeskMetrics> {
    const result = await db.rawQuery(`
      SELECT
        COUNT(t.id) AS total,
        COUNT(CASE WHEN s.is_close_stage = 0 OR s.is_close_stage IS NULL THEN 1 END) AS open_count,
        COUNT(CASE WHEN t.priority = 'urgent' AND (s.is_close_stage = 0 OR s.is_close_stage IS NULL) THEN 1 END) AS urgent_count,
        COUNT(CASE WHEN s.is_close_stage = 1 THEN 1 END) AS resolved_count
      FROM helpdesk_tickets t
      LEFT JOIN helpdesk_stages s ON t.stage_id = s.id
    `)

    const row = Array.isArray(result) ? result[0] : result.rows?.[0]

    return {
      total: Number(row?.total ?? 0),
      open: Number(row?.open_count ?? 0),
      urgent: Number(row?.urgent_count ?? 0),
      resolved: Number(row?.resolved_count ?? 0),
    }
  }
}

const helpdeskService = new HelpdeskService()
export default helpdeskService
