import { DateTime } from 'luxon'
import HelpdeskTicket from '../models/helpdesk_ticket.ts'
import HelpdeskStage from '../models/helpdesk_stage.ts'
import CsmTicketProfile from '../models/csm_ticket_profile.ts'
import CsmFollower from '../models/csm_follower.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { isHelpdeskPriority } from '../constants.ts'

export class TicketOperationsService {
  async moveStage(workItemId: number, companyId: number, stageId: number): Promise<HelpdeskTicket> {
    const item = await HelpdeskTicket.query()
      .where('id', workItemId)
      .where('company_id', companyId)
      .firstOrFail()

    if (item.lifecycleStatus === 'merged') {
      throw new Error('Birleştirilmiş kayıt taşınamaz.')
    }

    const stage = await HelpdeskStage.findOrFail(stageId)
    item.stageId = stage.id

    if (stage.isCloseStage) {
      item.lifecycleStatus = 'resolved'
      if (!item.resolvedAt) item.resolvedAt = DateTime.now()
    } else if (item.lifecycleStatus === 'new') {
      item.lifecycleStatus = 'in_progress'
    }

    await item.save()

    await audit.log({
      module: 'helpdesk',
      action: 'Aşama Değiştirildi',
      entityType: 'helpdesk_ticket',
      entityId: item.id,
      summary: `[${item.code}] aşaması "${stage.name}" olarak güncellendi.`,
    })

    return item
  }

  async updateQuickProperties(
    workItemId: number,
    companyId: number,
    payload: { priority?: string; assignedTo?: string; category?: string | null; tagsCsv?: string }
  ): Promise<HelpdeskTicket> {
    const item = await HelpdeskTicket.query()
      .where('id', workItemId)
      .where('company_id', companyId)
      .firstOrFail()

    if (item.lifecycleStatus === 'merged') {
      throw new Error('Birleştirilmiş bir kaydın özellikleri değiştirilemez.')
    }

    if (payload.priority && isHelpdeskPriority(payload.priority)) {
      item.priority = payload.priority
    }
    if (payload.assignedTo !== undefined) {
      item.assignedTo = payload.assignedTo.trim() || null
    }
    if (payload.category !== undefined) {
      item.category = payload.category?.trim() || null
    }
    await item.save()

    if (payload.tagsCsv !== undefined) {
      const tags = payload.tagsCsv
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
      const profile = await CsmTicketProfile.firstOrCreate(
        { workItemId: item.id },
        { companyId, workItemId: item.id, ticketType: 'question', tagsJson: '[]' }
      )
      profile.tagsJson = JSON.stringify(tags)
      await profile.save()
    }

    return item
  }

  async addFollower(
    workItemId: number,
    companyId: number,
    payload: { name: string; email?: string | null; type?: 'agent' | 'customer' }
  ): Promise<CsmFollower> {
    const item = await HelpdeskTicket.query()
      .where('id', workItemId)
      .where('company_id', companyId)
      .firstOrFail()

    if (item.lifecycleStatus === 'merged') {
      throw new Error('Birleştirilmiş bir kayda takipçi eklenemez.')
    }

    return CsmFollower.create({
      companyId,
      workItemId,
      followerName: payload.name.trim(),
      followerEmail: payload.email?.trim() || null,
      followerType: payload.type || 'agent',
    })
  }

  async removeFollower(followerId: number, companyId: number): Promise<number> {
    const follower = await CsmFollower.query()
      .where('id', followerId)
      .where('company_id', companyId)
      .firstOrFail()

    const parent = await HelpdeskTicket.query()
      .where('id', follower.workItemId)
      .where('company_id', companyId)
      .first()
    if (parent?.lifecycleStatus === 'merged') {
      throw new Error('Birleştirilmiş bir kaydın takipçileri değiştirilemez.')
    }

    const workItemId = follower.workItemId
    await follower.delete()
    return workItemId
  }
}

export default new TicketOperationsService()
