import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import HelpdeskTicket from '../models/helpdesk_ticket.ts'
import CsmCaseTask, { type CsmCaseTaskStatus } from '../models/csm_case_task.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'

export class CaseTaskService {
  async listForWorkItem(workItemId: number, companyId: number): Promise<CsmCaseTask[]> {
    return CsmCaseTask.query()
      .where('work_item_id', workItemId)
      .where('company_id', companyId)
      .orderBy('id', 'desc')
  }

  async create(
    workItemId: number,
    companyId: number,
    payload: {
      title: string
      description?: string | null
      assignedTo?: string | null
      department?: string | null
      priority?: string
      dueDate?: string | null
    }
  ): Promise<CsmCaseTask> {
    const title = payload.title.trim()
    if (!title) {
      throw new Error('Görev başlığı zorunludur.')
    }

    const { workItem, task } = await db.transaction(async (trx) => {
      const parent = await HelpdeskTicket.query({ client: trx })
        .where('id', workItemId)
        .where('company_id', companyId)
        .firstOrFail()

      if (parent.lifecycleStatus === 'merged') {
        throw new Error('Birleştirilmiş bir kayda yeni alt görev eklenemez.')
      }

      const code = await generateSequence(CsmCaseTask, {
        prefix: 'TSK',
        year: new Date().getFullYear(),
        padding: 4,
        column: 'code',
        client: trx,
      })

      const created = await CsmCaseTask.create(
        {
          companyId,
          workItemId: parent.id,
          code,
          title,
          description: payload.description?.trim() || null,
          assignedTo: payload.assignedTo?.trim() || null,
          department: payload.department?.trim() || null,
          priority: payload.priority || 'medium',
          status: 'open',
          dueDate: payload.dueDate || null,
        },
        { client: trx }
      )

      return { workItem: parent, task: created }
    })

    await audit.log({
      module: 'helpdesk',
      action: 'Vaka Alt Görevi Eklendi',
      entityType: 'csm_case_task',
      entityId: task.id,
      summary: `[${workItem.code}] altında "${task.title}" görevi oluşturuldu.`,
    })

    return task
  }

  async updateStatus(
    taskId: number,
    companyId: number,
    status: CsmCaseTaskStatus
  ): Promise<CsmCaseTask> {
    const task = await CsmCaseTask.query()
      .where('id', taskId)
      .where('company_id', companyId)
      .firstOrFail()

    const parent = await HelpdeskTicket.query()
      .where('id', task.workItemId)
      .where('company_id', companyId)
      .first()
    if (parent?.lifecycleStatus === 'merged') {
      throw new Error('Birleştirilmiş bir kaydın alt görevleri güncellenemez.')
    }

    task.status = status
    task.completedAt = status === 'completed' ? DateTime.now() : null
    await task.save()
    return task
  }

  async destroy(taskId: number, companyId: number): Promise<number> {
    const task = await CsmCaseTask.query()
      .where('id', taskId)
      .where('company_id', companyId)
      .firstOrFail()

    const parent = await HelpdeskTicket.query()
      .where('id', task.workItemId)
      .where('company_id', companyId)
      .first()
    if (parent?.lifecycleStatus === 'merged') {
      throw new Error('Birleştirilmiş bir kaydın alt görevleri silinemez.')
    }

    const workItemId = task.workItemId
    await task.delete()
    return workItemId
  }
}

export default new CaseTaskService()
