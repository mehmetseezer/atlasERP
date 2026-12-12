import { DateTime } from 'luxon'
import HelpdeskTicket from '../models/helpdesk_ticket.ts'
import CsmMessage, {
  type CsmMessageSenderType,
  type CsmMessageVisibility,
} from '../models/csm_message.ts'
import slaEngineService from './sla_engine_service.ts'
import csmEventService from './csm_event_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export interface PostMessagePayload {
  companyId: number
  workItemId: number
  visibility: CsmMessageVisibility
  senderType: CsmMessageSenderType
  senderId?: number | null
  senderName: string
  body: string
  recipientLabel?: string | null
  attachmentName?: string | null
  attachmentPath?: string | null
  attachmentMime?: string | null
}

export class ConversationService {
  /**
   * Agent view: returns ALL timeline messages (public, internal notes, side conversations).
   */
  async listAgentTimeline(workItemId: number, companyId: number): Promise<CsmMessage[]> {
    return CsmMessage.query()
      .where('work_item_id', workItemId)
      .where('company_id', companyId)
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
  }

  /**
   * Customer-facing / Portal view: STRICTLY returns ONLY `visibility = 'public'` messages
   * for a ticket owned by the customer (when customerId is provided) within company scope.
   * Internal notes and side conversations are NEVER exposed to customers.
   */
  async listCustomerVisibleMessages(
    workItemId: number,
    companyId: number,
    customerId?: number
  ): Promise<CsmMessage[]> {
    if (customerId !== undefined) {
      const ownedTicket = await HelpdeskTicket.query()
        .where('id', workItemId)
        .where('company_id', companyId)
        .where('customer_id', customerId)
        .first()
      if (!ownedTicket) {
        return []
      }
    }

    return CsmMessage.query()
      .where('work_item_id', workItemId)
      .where('company_id', companyId)
      .where('visibility', 'public')
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
  }

  /**
   * Resolves a message attachment for an authorized agent within the active company.
   */
  async findAttachmentForAgent(messageId: number, companyId: number): Promise<CsmMessage | null> {
    return CsmMessage.query()
      .where('id', messageId)
      .where('company_id', companyId)
      .whereNotNull('attachment_path')
      .first()
  }

  /**
   * Resolves a message attachment for a portal customer.
   * Attachments STRICTLY inherit message visibility: only `visibility = 'public'` messages
   * belonging to a ticket owned by `customerId` within `companyId` are accessible.
   */
  async findAttachmentForCustomer(
    messageId: number,
    customerId: number,
    companyId: number
  ): Promise<CsmMessage | null> {
    const msg = await CsmMessage.query()
      .where('id', messageId)
      .where('company_id', companyId)
      .where('visibility', 'public')
      .whereNotNull('attachment_path')
      .first()

    if (!msg) return null

    const ownedTicket = await HelpdeskTicket.query()
      .where('id', msg.workItemId)
      .where('company_id', companyId)
      .where('customer_id', customerId)
      .first()

    return ownedTicket ? msg : null
  }

  async postMessage(payload: PostMessagePayload): Promise<CsmMessage> {
    const body = payload.body.trim()
    if (!body) {
      throw new Error('Mesaj içeriği boş olamaz.')
    }

    const item = await HelpdeskTicket.query()
      .where('id', payload.workItemId)
      .where('company_id', payload.companyId)
      .firstOrFail()

    if (item.lifecycleStatus === 'merged') {
      throw new Error('Birleştirilmiş bir kayda yeni mesaj eklenemez.')
    }

    // Customers can NEVER post internal notes or side conversations
    const visibility: CsmMessageVisibility =
      payload.senderType === 'customer' ? 'public' : payload.visibility

    const msg = await CsmMessage.create({
      companyId: payload.companyId,
      workItemId: item.id,
      visibility,
      senderType: payload.senderType,
      senderId: payload.senderId || null,
      senderName: payload.senderName.trim() || 'Temsilci',
      body,
      recipientLabel: payload.recipientLabel?.trim() || null,
      attachmentName: payload.attachmentName || null,
      attachmentPath: payload.attachmentPath || null,
      attachmentMime: payload.attachmentMime || null,
    })

    // First public agent reply sets respondedAt for FRT / SLA tracking
    if (payload.senderType === 'agent' && visibility === 'public' && !item.respondedAt) {
      item.respondedAt = DateTime.now()
      if (item.lifecycleStatus === 'new') {
        item.lifecycleStatus = 'in_progress'
      }
      await item.save()
      await slaEngineService.completeMetric(item.id, payload.companyId, 'first_response')
      await csmEventService.emit(
        'work_item.first_response',
        item.id,
        { workItemId: item.id, code: item.code, messageId: msg.id },
        { companyId: payload.companyId }
      )
    }

    await audit.log({
      module: 'helpdesk',
      action:
        visibility === 'internal'
          ? 'İç Not Eklendi'
          : visibility === 'side_conversation'
            ? 'Yan Görüşme Eklendi'
            : 'Müşteri Yanıtı Gönderildi',
      entityType: 'csm_message',
      entityId: msg.id,
      summary: `[${item.code}] ${msg.senderName} (${visibility})`,
    })

    return msg
  }
}

export default new ConversationService()
