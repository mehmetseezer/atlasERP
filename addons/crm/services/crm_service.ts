import CrmLead from '../models/crm_lead.ts'
import SalesOrder from '../../sales/models/sales_order.ts'
import SalesOrderLine from '../../sales/models/sales_order_line.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import Contact from '../../contacts/models/contact.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import db from '@adonisjs/lucid/services/db'
import { roundMoney } from '../../../app/utils/money.ts'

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
    const revenue = roundMoney(Number(lead.expectedRevenue) || 0)

    // Hizmet veya varsayılan ürün şablonu
    const serviceProduct = await ProductTemplate.query().where('can_be_sold', true).first()
    const productId = serviceProduct ? serviceProduct.id : 1

    let salesOrder: SalesOrder = new SalesOrder()

    await db.transaction(async (trx) => {
      // 1. Cariyi belirle veya transaction içinde oluştur
      let targetContactId = lead.contactId
      if (!targetContactId) {
        const customerName = lead.partnerName || lead.name
        let contact = await Contact.findBy('name', customerName)
        if (!contact) {
          contact = new Contact()
          contact.useTransaction(trx)
          contact.name = customerName
          contact.email = lead.email || null
          contact.phone = lead.phone || null
          contact.isCustomer = true
          contact.isSupplier = false
          await contact.save()
        }
        targetContactId = contact.id
      }

      // 2. Satış Siparişi Başlığı
      salesOrder = new SalesOrder()
      salesOrder.useTransaction(trx)
      salesOrder.ref = soRef
      salesOrder.contactId = targetContactId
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
      lead.contactId = targetContactId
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
