import CrmLead from '../models/crm_lead.ts'
import SalesOrder from '../../sales/models/sales_order.ts'
import SalesOrderLine from '../../sales/models/sales_order_line.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import Contact from '../../contacts/models/contact.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import db from '@adonisjs/lucid/services/db'
import { roundMoney } from '../../../app/utils/money.ts'
import salesService from '../../sales/services/sales_service.ts'

export interface PipelineStats {
  totalExpectedRevenue: number
  totalWonRevenue: number
  activeCount: number
  wonCount: number
  winRate: number
}

export class CrmService {
  /**
   * 📊 Satış Hunisi İstatistikleri (Optimize SQL Agregasyonu)
   */
  async calculatePipelineKPIs(): Promise<PipelineStats> {
    const [wonStats, activeStats, lostStats] = await Promise.all([
      db.rawQuery(`SELECT COUNT(*) as count, COALESCE(SUM(expected_revenue), 0) as revenue FROM crm_leads WHERE stage = 'won'`),
      db.rawQuery(`SELECT COUNT(*) as count, COALESCE(SUM(expected_revenue), 0) as revenue FROM crm_leads WHERE stage != 'lost' AND stage != 'won'`),
      db.rawQuery(`SELECT COUNT(*) as count FROM crm_leads WHERE stage = 'lost'`),
    ])

    const wonRow = Array.isArray(wonStats) ? wonStats[0] : wonStats.rows?.[0]
    const activeRow = Array.isArray(activeStats) ? activeStats[0] : activeStats.rows?.[0]
    const lostRow = Array.isArray(lostStats) ? lostStats[0] : lostStats.rows?.[0]

    const wonCount = Number(wonRow?.count ?? 0)
    const wonRevenue = Number(wonRow?.revenue ?? 0)
    const activeCount = Number(activeRow?.count ?? 0)
    const activeRevenue = Number(activeRow?.revenue ?? 0)
    const lostCount = Number(lostRow?.count ?? 0)

    const totalResolved = wonCount + lostCount
    const winRate = totalResolved > 0 ? Math.round((wonCount / totalResolved) * 100) : 0

    return {
      totalExpectedRevenue: activeRevenue,
      totalWonRevenue: wonRevenue,
      activeCount,
      wonCount,
      winRate,
    }
  }

  /**
   * 🚀 Fırsattan Tek Tıkla Satış Siparişi Oluşturma (Tam Atomik Transaction & Kalem Entegrasyonu)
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

    // Sipariş seri numarası üretimi
    const soRef = await salesService.generateOrderReference()
    const today = new Date().toISOString().split('T')[0]
    const revenue = roundMoney(Number(lead.expectedRevenue) || 0)

    // Hizmet veya varsayılan ürün şablonu
    const serviceProduct = await ProductTemplate.query().where('can_be_sold', true).first()
    const productId = serviceProduct ? serviceProduct.id : 1

    // 1. Cariyi belirle (Transaction öncesinde kontrol et)
    let targetContactId = lead.contactId
    let contactToCreate: Contact | null = null
    if (!targetContactId) {
      const customerName = lead.partnerName || lead.name
      const existingContact = await Contact.findBy('name', customerName)
      if (existingContact) {
        targetContactId = existingContact.id
      } else {
        contactToCreate = new Contact()
        contactToCreate.name = customerName
        contactToCreate.email = lead.email || null
        contactToCreate.phone = lead.phone || null
        contactToCreate.isCustomer = true
        contactToCreate.isSupplier = false
      }
    }

    let salesOrder: SalesOrder = new SalesOrder()

    await db.transaction(async (trx) => {
      if (contactToCreate) {
        contactToCreate.useTransaction(trx)
        await contactToCreate.save()
        targetContactId = contactToCreate.id
      }

      const finalContactId = targetContactId || (contactToCreate ? contactToCreate.id : 1)

      // 2. Satış Siparişi Başlığı
      salesOrder = new SalesOrder()
      salesOrder.useTransaction(trx)
      salesOrder.ref = soRef
      salesOrder.contactId = finalContactId
      salesOrder.orderDate = today
      salesOrder.status = 'draft'
      salesOrder.totalAmount = revenue
      salesOrder.notes = `CRM Satış Fırsatından ("${lead.name}") tek tıkla oluşturuldu.`
      await salesOrder.save()

      // 3. Satış Siparişi Kalemi (Line Item) oluştur
      const orderLine = new SalesOrderLine()
      orderLine.useTransaction(trx)
      orderLine.salesOrderId = salesOrder.id
      orderLine.productId = productId
      orderLine.productName = lead.name || (serviceProduct ? serviceProduct.name : 'Teklif Kalemi')
      orderLine.qty = 1
      orderLine.unitPrice = revenue
      orderLine.subtotal = revenue
      await orderLine.save()

      // 4. CRM Fırsatını Kazanıldı (Won) olarak güncelle
      lead.useTransaction(trx)
      lead.contactId = finalContactId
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
