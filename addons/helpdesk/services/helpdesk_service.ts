import { DateTime } from 'luxon'
import HelpdeskTicket from '../models/helpdesk_ticket.ts'
import HelpdeskStage from '../models/helpdesk_stage.ts'
import HelpdeskSla from '../models/helpdesk_sla.ts'

export class HelpdeskService {
  /**
   * Benzersiz Bilet Kodu Üret (Örn: TCK-2026-0001)
   */
  async generateTicketCode(): Promise<string> {
    const year = new Date().getFullYear()
    const count = await HelpdeskTicket.query().count('* as total')
    const nextNum = Number(count[0].$extras.total || 0) + 1
    return `TCK-${year}-${String(nextNum).padStart(4, '0')}`
  }

  /**
   * Önceliğe Göre Uygun SLA Politikasını Bul ve Bitiş Sürelerini Hesapla
   */
  async calculateSlaDeadlines(priority: string): Promise<{
    sla: HelpdeskSla | null
    responseDeadline: DateTime
    resolveDeadline: DateTime
  }> {
    const sla = await HelpdeskSla.query().where('priority', priority).first()
    const now = DateTime.now()

    const responseHours = sla ? Number(sla.targetResponseHours) : priority === 'urgent' ? 1 : priority === 'high' ? 4 : 8
    const resolveHours = sla ? Number(sla.targetResolveHours) : priority === 'urgent' ? 4 : priority === 'high' ? 12 : 24

    return {
      sla,
      responseDeadline: now.plus({ hours: responseHours }),
      resolveDeadline: now.plus({ hours: resolveHours }),
    }
  }

  /**
   * Varsayılan Başlangıç Aşamasını Getir
   */
  async getDefaultStage(): Promise<HelpdeskStage> {
    let stage = await HelpdeskStage.query().orderBy('sequence', 'asc').first()
    if (!stage) {
      stage = await HelpdeskStage.create({
        name: 'Yeni Talep',
        sequence: 10,
        isCloseStage: false,
        color: 'blue',
      })
    }
    return stage
  }

  /**
   * İstatistik Özeti
   */
  async getMetrics() {
    const [total, open, urgent, resolved] = await Promise.all([
      HelpdeskTicket.query().count('* as total'),
      HelpdeskTicket.query().whereHas('stage', (q) => q.where('is_close_stage', false)).count('* as total'),
      HelpdeskTicket.query().where('priority', 'urgent').whereHas('stage', (q) => q.where('is_close_stage', false)).count('* as total'),
      HelpdeskTicket.query().whereHas('stage', (q) => q.where('is_close_stage', true)).count('* as total'),
    ])

    return {
      total: Number(total[0].$extras.total || 0),
      open: Number(open[0].$extras.total || 0),
      urgent: Number(urgent[0].$extras.total || 0),
      resolved: Number(resolved[0].$extras.total || 0),
    }
  }
}

const helpdeskService = new HelpdeskService()
export default helpdeskService
