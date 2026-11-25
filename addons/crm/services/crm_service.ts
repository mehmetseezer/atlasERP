import CrmLead from '../models/crm_lead.ts'
import SalesOrder from '../../sales/models/sales_order.ts'
import SalesOrderLine from '../../sales/models/sales_order_line.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import Contact from '../../contacts/models/contact.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import db from '@adonisjs/lucid/services/db'
import { roundMoney } from '../../../app/utils/money.ts'
import salesService from '../../sales/services/sales_service.ts'
import { CRM_STAGE_DEFINITIONS } from '../constants.ts'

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
    const result = await db.rawQuery(`
      SELECT
        COALESCE(SUM(CASE WHEN stage = 'won'  THEN expected_revenue ELSE 0 END), 0) AS won_revenue,
        COUNT(CASE WHEN stage = 'won'  THEN 1 END)                                    AS won_count,
        COUNT(CASE WHEN stage = 'lost' THEN 1 END)                                    AS lost_count,
        COALESCE(SUM(CASE WHEN stage NOT IN ('won','lost') THEN expected_revenue ELSE 0 END), 0) AS active_revenue,
        COUNT(CASE WHEN stage NOT IN ('won','lost') THEN 1 END)                       AS active_count
      FROM crm_leads
    `)

    const row = Array.isArray(result) ? result[0] : result.rows?.[0]

    const wonCount = Number(row?.won_count ?? 0)
    const lostCount = Number(row?.lost_count ?? 0)
    const wonRevenue = Number(row?.won_revenue ?? 0)
    const activeCount = Number(row?.active_count ?? 0)
    const activeRevenue = Number(row?.active_revenue ?? 0)

    const totalResolved = wonCount + lostCount
    const winRate = totalResolved > 0 ? Math.round((wonCount / totalResolved) * 100) : 0

    return {
      totalExpectedRevenue: roundMoney(activeRevenue),
      totalWonRevenue: roundMoney(wonRevenue),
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

    // Eğer zaten siparişe dönüştürülmüşse mevcut siparişi döndür (idempotent)
    if (lead.salesOrderId) {
      const existing = await SalesOrder.find(lead.salesOrderId)
      if (existing) return existing
    }

    const today = new Date().toISOString().split('T')[0]
    const revenue = roundMoney(Number(lead.expectedRevenue) || 0)

    // Hizmet veya varsayılan ürün şablonu
    const serviceProduct = await ProductTemplate.query().where('can_be_sold', true).first()
    if (!serviceProduct) {
      throw new Error('Satışa uygun hiçbir ürün bulunamadı. Lütfen önce bir ürün tanımlayın.')
    }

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

    // Carisi belirsiz ve oluşturulamazsa hata ver
    if (!targetContactId && !contactToCreate) {
      throw new Error('Fırsat için cari belirlenemedi.')
    }

    let salesOrder: SalesOrder = new SalesOrder()
    let soRef = ''

    await db.transaction(async (trx) => {
      // 🔒 Sequence transaction içinde alınıyor — mükerrer ref önlendi
      soRef = await salesService.generateOrderReference()

      if (contactToCreate) {
        contactToCreate.useTransaction(trx)
        await contactToCreate.save()
        targetContactId = contactToCreate.id
      }

      const finalContactId = targetContactId!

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
      orderLine.productId = serviceProduct.id
      orderLine.productName = lead.name || serviceProduct.name
      orderLine.qty = 1
      orderLine.unitPrice = revenue
      orderLine.subtotal = revenue
      await orderLine.save()

      // 4. CRM Fırsatını Kazanıldı (Won) olarak güncelle
      lead.useTransaction(trx)
      lead.contactId = finalContactId
      lead.salesOrderId = salesOrder.id
      lead.stage = CRM_STAGE_DEFINITIONS.won.code
      lead.probability = CRM_STAGE_DEFINITIONS.won.defaultProbability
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

  /**
   * 📈 Odoo Tarzı Ağırlıklı Satış Tahmini & Kota Gerçekleşme Analitiği
   */
  async calculateForecastAnalytics(monthlyQuota = 100000): Promise<{
    nominalRevenue: number
    weightedForecast: number
    monthlyQuota: number
    quotaRealizationRate: number
    stageBreakdown: Array<{ stage: string; count: number; revenue: number; weighted: number }>
  }> {
    const leads = await CrmLead.query().whereNot('stage', 'lost')

    let nominalRevenue = 0
    let weightedForecast = 0
    const stageMap: Record<string, { count: number; revenue: number; weighted: number }> = {}

    for (const lead of leads) {
      const rev = Number(lead.expectedRevenue) || 0
      const prob = Number(lead.probability) || 0
      const weighted = roundMoney((rev * prob) / 100)

      nominalRevenue += rev
      weightedForecast += weighted

      if (!stageMap[lead.stage]) {
        stageMap[lead.stage] = { count: 0, revenue: 0, weighted: 0 }
      }
      stageMap[lead.stage].count++
      stageMap[lead.stage].revenue += rev
      stageMap[lead.stage].weighted += weighted
    }

    const quotaRealizationRate =
      monthlyQuota > 0 ? roundMoney((weightedForecast / monthlyQuota) * 100) : 0

    const stageBreakdown = Object.entries(stageMap).map(([stage, data]) => ({
      stage,
      count: data.count,
      revenue: roundMoney(data.revenue),
      weighted: roundMoney(data.weighted),
    }))

    return {
      nominalRevenue: roundMoney(nominalRevenue),
      weightedForecast: roundMoney(weightedForecast),
      monthlyQuota,
      quotaRealizationRate,
      stageBreakdown,
    }
  }

  /**
   * 🎯 Odoo CRM Fırsat Otomatik Atama Motoru (Workload-based Round-Robin Assignment)
   * Aday kullanıcılar arasında aktif (kapanmamış) iş yükü en az olan temsilciye atama yapar.
   */
  async autoAssignLead(
    leadId: number,
    candidates: Array<{ id: number; name: string } | number>
  ): Promise<{ lead: CrmLead; assignedUserId: number; assignedUserName: string }> {
    const lead = await CrmLead.find(leadId)
    if (!lead) {
      throw new Error('Fırsat kaydı bulunamadı.')
    }

    if (!candidates || candidates.length === 0) {
      throw new Error('Atama yapılacak aday kullanıcı listesi boş olamaz.')
    }

    // Adayları normalize et
    const parsedCandidates: Array<{ id: number; name: string }> = candidates.map((c) => {
      if (typeof c === 'number') {
        return { id: c, name: `Kullanıcı #${c}` }
      }
      return c
    })

    const candidateIds = parsedCandidates.map((c) => c.id)

    // Açık fırsat sayısını hesapla
    const activeLeads = await db.rawQuery(
      `SELECT user_id, COUNT(*) as count 
       FROM crm_leads 
       WHERE user_id IN (${candidateIds.join(',')}) AND stage NOT IN ('won', 'lost') 
       GROUP BY user_id`
    )

    const rows = Array.isArray(activeLeads) ? activeLeads : activeLeads.rows || []
    const countMap: Record<number, number> = {}
    for (const r of rows) {
      countMap[Number(r.user_id)] = Number(r.count)
    }

    // En az iş yükü olan adayı seç
    let bestCandidate = parsedCandidates[0]
    let minLoad = countMap[bestCandidate.id] || 0

    for (const candidate of parsedCandidates) {
      const load = countMap[candidate.id] || 0
      if (load < minLoad) {
        minLoad = load
        bestCandidate = candidate
      }
    }

    lead.userId = bestCandidate.id
    lead.assignedTo = bestCandidate.name
    await lead.save()

    return {
      lead,
      assignedUserId: bestCandidate.id,
      assignedUserName: bestCandidate.name,
    }
  }
}

const crmService = new CrmService()
export default crmService
