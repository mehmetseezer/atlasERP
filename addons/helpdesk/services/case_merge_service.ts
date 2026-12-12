import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import HelpdeskTicket from '../models/helpdesk_ticket.ts'
import CsmMessage from '../models/csm_message.ts'
import CsmCaseTask from '../models/csm_case_task.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export class CaseMergeService {
  /**
   * Atomically merges a source work item into a target master work item within the same company.
   * - Prevents self-merge, cross-company merge, or merging an already merged item.
   * - Moves all messages, tasks, and child cases to the target.
   * - Marks source as lifecycleStatus = 'merged' + mergedIntoId = targetId.
   */
  async merge(
    sourceId: number,
    targetId: number,
    companyId: number,
    actorName: string
  ): Promise<{
    source: HelpdeskTicket
    target: HelpdeskTicket
    movedMessages: number
    movedTasks: number
  }> {
    if (sourceId === targetId) {
      throw new Error('Bir kayıt kendi kendisiyle birleştirilemez.')
    }

    const result = await db.transaction(async (trx) => {
      const source = await HelpdeskTicket.query({ client: trx })
        .where('id', sourceId)
        .where('company_id', companyId)
        .first()
      const target = await HelpdeskTicket.query({ client: trx })
        .where('id', targetId)
        .where('company_id', companyId)
        .first()

      if (!source || !target) {
        throw new Error('Kaynak veya hedef kayıt bulunamadı (şirket izolasyonu kontrol edildi).')
      }
      if (source.lifecycleStatus === 'merged') {
        throw new Error('Kaynak kayıt zaten başka bir kayıtla birleştirilmiş.')
      }
      if (target.lifecycleStatus === 'merged') {
        throw new Error('Birleştirilmiş bir kayıt hedef olarak seçilemez.')
      }

      // Move messages and tasks to target
      const movedMessagesRes = await CsmMessage.query({ client: trx })
        .where('work_item_id', source.id)
        .where('company_id', companyId)
        .update({ work_item_id: target.id })

      const movedTasksRes = await CsmCaseTask.query({ client: trx })
        .where('work_item_id', source.id)
        .where('company_id', companyId)
        .update({ work_item_id: target.id })

      // Re-parent any child cases of source to target (preventing cycles)
      await HelpdeskTicket.query({ client: trx })
        .where('parent_id', source.id)
        .where('company_id', companyId)
        .whereNot('id', target.id)
        .update({ parent_id: target.id })

      // Record internal system audit message on target
      await CsmMessage.create(
        {
          companyId,
          workItemId: target.id,
          visibility: 'internal',
          senderType: 'system',
          senderName: actorName || 'Sistem',
          body: `[${source.code}] "${source.title}" kaydı bu ana kayıt ile birleştirildi.`,
        },
        { client: trx }
      )

      // Mark source as merged and closed
      source.lifecycleStatus = 'merged'
      source.mergedIntoId = target.id
      source.closedAt = DateTime.now()
      await source.save()

      return {
        source,
        target,
        movedMessages: Array.isArray(movedMessagesRes)
          ? Number(movedMessagesRes[0] || 0)
          : Number(movedMessagesRes || 0),
        movedTasks: Array.isArray(movedTasksRes)
          ? Number(movedTasksRes[0] || 0)
          : Number(movedTasksRes || 0),
      }
    })

    await audit.log({
      module: 'helpdesk',
      action: 'Vaka / Bilet Birleştirildi',
      entityType: 'helpdesk_ticket',
      entityId: result.target.id,
      summary: `[${result.source.code}] → [${result.target.code}] ile birleştirildi (${actorName}).`,
    })

    return result
  }
}

export default new CaseMergeService()
