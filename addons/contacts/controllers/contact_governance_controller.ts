import type { HttpContext } from '@adonisjs/core/http'
import Contact from '../models/contact.ts'
import ContactDocument from '../models/contact_document.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import {
  DOCUMENT_TYPE_DEFINITIONS,
  PARTNER_LIFECYCLE_DEFINITIONS,
  RISK_LEVEL_DEFINITIONS,
  type PartnerLifecycleStatus,
} from '../constants.ts'
import contactGovernanceService from '../services/contact_governance_service.ts'

export default class ContactGovernanceController {
  /**
   * Lifecycle state transition (/contacts/:id/lifecycle)
   */
  async transitionLifecycle({ params, request, response, session, auth }: HttpContext) {
    const targetStatus = request.input('target_status') as PartnerLifecycleStatus
    const reason = String(request.input('reason') || '').trim() || null
    try {
      const contact = await contactGovernanceService.transitionLifecycle(
        Number(params.id),
        targetStatus,
        reason,
        auth?.user?.id || null
      )
      await audit.log({
        module: 'contacts',
        action: 'Yaşam Döngüsü Değişti',
        summary: `"${contact.name}" → ${PARTNER_LIFECYCLE_DEFINITIONS[targetStatus]?.label || targetStatus}`,
        entityType: 'contact',
        entityId: contact.id,
      })
      session.flash(
        'success',
        `Durum "${PARTNER_LIFECYCLE_DEFINITIONS[targetStatus]?.label || targetStatus}" olarak güncellendi.`
      )
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'Durum geçişi başarısız.')
    }
    return response.redirect(`/contacts/${params.id}`)
  }

  /**
   * Credit & Risk Management Hub (/contacts/risk)
   */
  async riskHub({ view, request }: HttpContext) {
    const riskFilter = request.input('risk', '')
    const statusFilter = request.input('status', '')

    let query = Contact.query()
      .preload('segment')
      .preload('paymentTerm')
      .orderBy('credit_limit', 'desc')
    if (riskFilter) query = query.where('risk_level', riskFilter)
    if (statusFilter) query = query.where('lifecycle_status', statusFilter)

    const partners = await query
    const allPartners = await Contact.query()

    const kpis = {
      totalCreditLimit: allPartners.reduce((s, c) => s + Number(c.creditLimit || 0), 0),
      onHoldCount: allPartners.filter((c) => c.lifecycleStatus === 'on_hold').length,
      blockedCount: allPartners.filter((c) => c.lifecycleStatus === 'blocked').length,
      highRiskCount: allPartners.filter((c) => c.riskLevel === 'high' || c.riskLevel === 'critical')
        .length,
    }

    return view.render('contacts::risk', {
      partners,
      kpis,
      riskFilter,
      statusFilter,
      lifecycleDefs: PARTNER_LIFECYCLE_DEFINITIONS,
      riskDefs: RISK_LEVEL_DEFINITIONS,
    })
  }

  /**
   * Duplicate Detection & Merge Center (/contacts/duplicates)
   */
  async duplicatesHub({ view }: HttpContext) {
    const pairs = await contactGovernanceService.scanDuplicates()
    return view.render('contacts::duplicates', { pairs })
  }

  /**
   * Execute Atomic Merge (/contacts/duplicates/merge)
   */
  async merge({ request, response, session, auth }: HttpContext) {
    const masterId = Number(request.input('master_id'))
    const duplicateId = Number(request.input('duplicate_id'))
    try {
      const { master, duplicate } = await contactGovernanceService.mergePartners(
        masterId,
        duplicateId,
        auth?.user?.id || null
      )
      await audit.log({
        module: 'contacts',
        action: 'Mükerrer Cari Birleştirildi',
        summary: `"${duplicate.name}" (#${duplicate.id}) → "${master.name}" (#${master.id}) ana kaydına birleştirildi.`,
        entityType: 'contact',
        entityId: master.id,
      })
      session.flash(
        'success',
        `"${duplicate.name}" kaydı "${master.name}" ana kartına başarıyla birleştirildi.`
      )
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'Birleştirme başarısız.')
    }
    return response.redirect('/contacts/duplicates')
  }

  /**
   * KYC & Compliance Documents Hub (/contacts/documents)
   */
  async documentsHub({ view, request }: HttpContext) {
    const statusFilter = request.input('status', '')
    let query = ContactDocument.query().preload('contact').orderBy('expiry_date', 'asc')
    if (statusFilter) query = query.where('verification_status', statusFilter)

    const [documents, allDocs, contacts] = await Promise.all([
      query,
      ContactDocument.query(),
      Contact.query().orderBy('name', 'asc').limit(200),
    ])

    const todayIso = new Date().toISOString().slice(0, 10)
    const kpis = {
      total: allDocs.length,
      verified: allDocs.filter((d) => d.verificationStatus === 'verified').length,
      pending: allDocs.filter((d) => d.verificationStatus === 'pending').length,
      expired: allDocs.filter(
        (d) => d.verificationStatus === 'expired' || (d.expiryDate && d.expiryDate < todayIso)
      ).length,
    }

    return view.render('contacts::documents', {
      documents,
      contacts,
      kpis,
      statusFilter,
      todayIso,
      documentTypeDefs: DOCUMENT_TYPE_DEFINITIONS,
    })
  }
}
