import { DateTime } from 'luxon'
import HelpdeskTicket from '../models/helpdesk_ticket.ts'
import CsmCaseTask, { type CsmCaseTaskStatus } from '../models/csm_case_task.ts'
import audit from '../../../app/core/audit/audit_service.ts'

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
    const workItem = await HelpdeskTicket.query()
      .where('id', workItemId)
      .where('company_id', companyId)
      .firstOrFail()

    const title = payload.title.trim()
    if (!title) {
      throw new Error('Görev başlığı zorunludur.')
    }

    const code = `TSK-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`
    const task = await CsmCaseTask.create({
      companyId,
      workItemId: workItem.id,
      code,
      title,
      description: payload.description?.trim() || null,
      assignedTo: payload.assignedTo?.trim() || null,
      department: payload.department?.trim() || null,
      priority: payload.priority || 'medium',
      status: 'open',
      dueDate: payload.dueDate || null,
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
    const workItemId = task.workItemId
    await task.delete()
    return workItemId
  }
}

export default new CaseTaskService()
