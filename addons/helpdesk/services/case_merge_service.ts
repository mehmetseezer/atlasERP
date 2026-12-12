import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import HelpdeskTicket from '../models/helpdesk_ticket.ts'
import CsmMessage from '../models/csm_message.ts'
import CsmCaseTask from '../models/csm_case_task.ts'
import CsmFollower from '../models/csm_follower.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export class CaseMergeService {
  /**
   * Atomically merges a source work item into a target master work item within the same company.
   * - Prevents self-merge, cross-company merge, repeated merge, concurrent double-merge, and indirect parent cycles.
   * - Moves all messages (with attachments), tasks, followers (deduplicated), and child cases to the target.
   * - Marks source as lifecycleStatus = 'merged' + mergedIntoId = targetId atomically.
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
    movedFollowers: number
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

      // Atomic guard against concurrent merge race conditions
      const nowSql = DateTime.now().toSQL()
      const claimedRes = await HelpdeskTicket.query({ client: trx })
        .where('id', source.id)
        .where('company_id', companyId)
        .whereNot('lifecycle_status', 'merged')
        .update({
          lifecycle_status: 'merged',
          merged_into_id: target.id,
          closed_at: nowSql,
        })

      const claimedCount = Array.isArray(claimedRes)
        ? Number(claimedRes[0] || 0)
        : Number(claimedRes || 0)
      if (claimedCount === 0) {
        throw new Error('Kaynak kayıt eşzamanlı bir işlem tarafından zaten birleştirildi.')
      }

      // Prevent indirect circular parent-child relationship if target is a descendant of source
      let cursorParentId = target.parentId
      const visited = new Set<number>([target.id])
      while (cursorParentId && !visited.has(cursorParentId)) {
        if (cursorParentId === source.id) {
          target.parentId =
            source.parentId && source.parentId !== target.id ? source.parentId : null
          target.useTransaction(trx)
          await target.save()
          break
        }
        visited.add(cursorParentId)
        const ancestor = await HelpdeskTicket.query({ client: trx })
          .where('id', cursorParentId)
          .where('company_id', companyId)
          .select('id', 'parent_id')
          .first()
        cursorParentId = ancestor?.parentId || null
      }

      // Move messages (preserving attachments) and tasks to target
      const movedMessagesRes = await CsmMessage.query({ client: trx })
        .where('work_item_id', source.id)
        .where('company_id', companyId)
        .update({ work_item_id: target.id })

      const movedTasksRes = await CsmCaseTask.query({ client: trx })
        .where('work_item_id', source.id)
        .where('company_id', companyId)
        .update({ work_item_id: target.id })

      // Move followers with deduplication
      const sourceFollowers = await CsmFollower.query({ client: trx })
        .where('work_item_id', source.id)
        .where('company_id', companyId)
      const targetFollowers = await CsmFollower.query({ client: trx })
        .where('work_item_id', target.id)
        .where('company_id', companyId)

      const existingKeys = new Set(
        targetFollowers.map(
          (f) => `${f.followerName.toLowerCase()}::${(f.followerEmail || '').toLowerCase()}`
        )
      )
      let movedFollowers = 0
      for (const sf of sourceFollowers) {
        const key = `${sf.followerName.toLowerCase()}::${(sf.followerEmail || '').toLowerCase()}`
        sf.useTransaction(trx)
        if (existingKeys.has(key)) {
          await sf.delete()
        } else {
          sf.workItemId = target.id
          await sf.save()
          existingKeys.add(key)
          movedFollowers++
        }
      }

      // Re-parent any child cases of source to target (preventing self-parent)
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

      source.lifecycleStatus = 'merged'
      source.mergedIntoId = target.id
      source.closedAt = DateTime.now()

      return {
        source,
        target,
        movedMessages: Array.isArray(movedMessagesRes)
          ? Number(movedMessagesRes[0] || 0)
          : Number(movedMessagesRes || 0),
        movedTasks: Array.isArray(movedTasksRes)
          ? Number(movedTasksRes[0] || 0)
          : Number(movedTasksRes || 0),
        movedFollowers,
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
