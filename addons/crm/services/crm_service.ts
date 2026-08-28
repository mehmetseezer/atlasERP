import CrmLead from '../models/crm_lead.ts'
import SalesOrder from '../../sales/models/sales_order.ts'
import Contact from '../../contacts/models/contact.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import db from '@adonisjs/lucid/services/db'

export interface PipelineStats {
  totalExpectedRevenue: number
  totalWonRevenue: number
  activeCount: number
  wonCount: number
  winRate: number
}

export class CrmService {
  /**
   * 📊 Satış Hunisi İstatistikleri
   */
  async calculatePipelineKPIs(): Promise<PipelineStats> {
    const leads = await CrmLead.all()

    let totalExpectedRevenue = 0
    let totalWonRevenue = 0
    let activeCount = 0
    let wonCount = 0

    for (const lead of leads) {
      if (lead.stage === 'won') {
        wonCount++
        totalWonRevenue += Number(lead.expectedRevenue) || 0
      } else if (lead.stage !== 'lost') {
        activeCount++
        totalExpectedRevenue += Number(lead.expectedRevenue) || 0
      }
    }

    const totalResolved = wonCount + leads.filter((l) => l.stage === 'lost').length
    const winRate = totalResolved > 0 ? Math.round((wonCount / totalResolved) * 100) : 0

    return {
      totalExpectedRevenue,
      totalWonRevenue,
      activeCount,
      wonCount,
      winRate,
    }
  }

  /**
   * 🚀 Fırsattan Tek Tıkla Satış Siparişi Oluşturma
   */
  async convertToSalesOrder(leadId: number): Promise<SalesOrder> {
    const lead = await CrmLead.query().where('id', leadId).preload('contact').first()
    if (!lead) {
      throw new Error('Fırsat kaydı bulunamadı.')
    }

    // Eğer zaten siparişe dönüştürülmüşse mevcut siparişi döndür
    if (lead.salesOrderId) {
      const existing = await SalesOrder.find(lead.salesOrderId)
      if (existing) return existing
    }

    // Cariyi belirle veya oluştur
    let contactId = lead.contactId
    if (!contactId) {
      const customerName = lead.partnerName || lead.name
      let contact = await Contact.findBy('name', customerName)
      if (!contact) {
        contact = new Contact()
        contact.name = customerName
        contact.email = lead.email || null
        contact.phone = lead.phone || null
        contact.isCustomer = true
        contact.isSupplier = false
        await contact.save()
      }
      contactId = contact.id
      lead.contactId = contact.id
    }

    // Sipariş seri numarası üretimi
    const currentYear = new Date().getFullYear()
    const lastSo = await SalesOrder.query().whereILike('ref', `SO-${currentYear}-%`).orderBy('id', 'desc').first()
    let nextNum = 1
    if (lastSo) {
      const parts = lastSo.ref.split('-')
      if (parts.length === 3) {
        const parsed = parseInt(parts[2], 10)
        if (!isNaN(parsed)) nextNum = parsed + 1
      }
    }
    const soRef = `SO-${currentYear}-${String(nextNum).padStart(4, '0')}`
    const today = new Date().toISOString().split('T')[0]

    let salesOrder: SalesOrder = new SalesOrder()
    await db.transaction(async (trx) => {
      salesOrder = new SalesOrder()
      salesOrder.useTransaction(trx)
      salesOrder.ref = soRef
      salesOrder.contactId = contactId!
      salesOrder.orderDate = today
      salesOrder.status = 'draft'
      salesOrder.totalAmount = Number(lead.expectedRevenue) || 0
      salesOrder.notes = `CRM Fırsatından ("${lead.name}") oluşturuldu.`
      await salesOrder.save()

      lead.useTransaction(trx)
      lead.salesOrderId = salesOrder.id
      lead.stage = 'won'
      lead.probability = 100
      await lead.save()
    })

    await audit.log({
      module: 'crm',
      action: 'Fırsat Satışa Dönüştürüldü',
      summary: `"${lead.name}" fırsatı kazanıldı ve "${soRef}" satış siparişine dönüştürüldü.`,
      entityType: 'crm_lead',
      entityId: lead.id,
    })

    return salesOrder
  }
}

const crmService = new CrmService()
export default crmService
