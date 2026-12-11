import type { HttpContext } from '@adonisjs/core/http'
import Company from '../../base/models/company.ts'
import Contact from '../models/contact.ts'
import ContactSegment from '../models/contact_segment.ts'
import ContactPaymentTerm from '../models/contact_payment_term.ts'
import ContactDocument from '../models/contact_document.ts'
import ContactActivity from '../models/contact_activity.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'
import {
  ADDRESS_TYPE_DEFINITIONS,
  CONTACT_ROLE_DEFINITIONS,
  DOCUMENT_TYPE_DEFINITIONS,
  PARTNER_CATEGORY_DEFINITIONS,
  PARTNER_LIFECYCLE_DEFINITIONS,
  RELATIONSHIP_TYPE_DEFINITIONS,
  RISK_LEVEL_DEFINITIONS,
} from '../constants.ts'
import { PartnerLifecycleEngine } from '../domain/partner_lifecycle_engine.ts'
import { BusinessPartnerQualityEngine } from '../domain/business_partner_quality_engine.ts'
import contactBpService from '../services/contact_bp_service.ts'
import contactGovernanceService from '../services/contact_governance_service.ts'

export default class ContactController {
  /**
   * Executive Overview Dashboard (/contacts/overview)
   */
  async overview({ view }: HttpContext) {
    await contactBpService.ensureBaselineMasterData()
    const [allContacts, segments, paymentTerms, docs, recentActivities, duplicates] =
      await Promise.all([
        Contact.query().preload('segment').orderBy('updated_at', 'desc'),
        ContactSegment.query().where('is_active', true).orderBy('name', 'asc'),
        ContactPaymentTerm.query().where('is_active', true).orderBy('days', 'asc'),
        ContactDocument.query().preload('contact').orderBy('created_at', 'desc').limit(10),
        ContactActivity.query().preload('contact').orderBy('created_at', 'desc').limit(12),
        contactGovernanceService.scanDuplicates(),
      ])

    const total = allContacts.length
    const customersCount = allContacts.filter((c) => c.isCustomer).length
    const suppliersCount = allContacts.filter((c) => c.isSupplier).length
    const onHoldOrBlocked = allContacts.filter(
      (c) => c.lifecycleStatus === 'on_hold' || c.lifecycleStatus === 'blocked'
    ).length
    const pendingApproval = allContacts.filter(
      (c) => c.lifecycleStatus === 'pending_approval'
    ).length
    const avgQuality =
      total > 0
        ? Math.round(
            allContacts.reduce((acc, c) => acc + Number(c.dataQualityScore || 50), 0) / total
          )
        : 0

    const gradeCounts = { A: 0, B: 0, C: 0, D: 0 }
    for (const c of allContacts) {
      const g = (c.dataQualityGrade || 'C') as keyof typeof gradeCounts
      if (g in gradeCounts) gradeCounts[g]++
    }

    const riskyPartners = allContacts
      .filter(
        (c) =>
          c.riskLevel === 'high' ||
          c.riskLevel === 'critical' ||
          c.lifecycleStatus === 'on_hold' ||
          c.lifecycleStatus === 'blocked'
      )
      .slice(0, 6)

    const todayIso = new Date().toISOString().slice(0, 10)
    const expiringDocs = docs.filter((d) => d.expiryDate && d.expiryDate <= todayIso).length

    return view.render('contacts::overview', {
      kpis: {
        total,
        customersCount,
        suppliersCount,
        onHoldOrBlocked,
        pendingApproval,
        avgQuality,
        duplicatesCount: duplicates.length,
        expiringDocs,
      },
      gradeCounts,
      riskyPartners,
      recentContacts: allContacts.slice(0, 8),
      recentActivities,
      segmentsCount: segments.length,
      paymentTermsCount: paymentTerms.length,
      lifecycleDefs: PARTNER_LIFECYCLE_DEFINITIONS,
      riskDefs: RISK_LEVEL_DEFINITIONS,
    })
  }

  /**
   * Business Partner Directory (/contacts)
   */
  async index({ view, request, response }: HttpContext) {
    await contactBpService.ensureBaselineMasterData()
    const searchQuery = request.input('q', '').trim()
    const typeFilter = request.input('type', '')
    const roleFilter = request.input('role', '')
    const categoryFilter = request.input('category', '')
    const segmentFilter = request.input('segment_id', '')
    const statusFilter = request.input('status', '')
    const viewMode = request.input('view', 'table')

    let query = Contact.query()
      .preload('segment')
      .preload('paymentTerm')
      .preload('roles')
      .orderBy('name', 'asc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder
          .whereILike('name', `%${searchQuery}%`)
          .orWhereILike('bp_code', `%${searchQuery}%`)
          .orWhereILike('legal_name', `%${searchQuery}%`)
          .orWhereILike('company', `%${searchQuery}%`)
          .orWhereILike('email', `%${searchQuery}%`)
          .orWhereILike('phone', `%${searchQuery}%`)
          .orWhereILike('tax_id', `%${searchQuery}%`)
          .orWhereILike('city', `%${searchQuery}%`)
      })
    }

    if (typeFilter === 'individual' || typeFilter === 'company') {
      query = query.where('type', typeFilter)
    }
    if (
      categoryFilter === 'organization' ||
      categoryFilter === 'person' ||
      categoryFilter === 'group'
    ) {
      query = query.where('partner_category', categoryFilter)
    }
    if (segmentFilter) {
      query = query.where('segment_id', Number(segmentFilter))
    }
    if (statusFilter) {
      query = query.where('lifecycle_status', statusFilter)
    }

    if (typeFilter === 'customer' || roleFilter === 'customer') {
      query = query.where('is_customer', true)
    } else if (
      typeFilter === 'vendor' ||
      typeFilter === 'supplier' ||
      roleFilter === 'supplier' ||
      roleFilter === 'vendor'
    ) {
      query = query.where('is_supplier', true)
    }

    if (request.input('export') === 'csv') {
      const allContacts = await query
      return sendCsvExport(
        response,
        'is-ortaklari',
        [
          { header: 'BP Kodu', value: (c) => c.bpCode || `BP-${c.id}` },
          { header: 'Unvan / Ad', value: (c) => c.name },
          { header: 'Resmi Unvan', value: (c) => c.legalName || '' },
          { header: 'Tür', value: (c) => c.type },
          { header: 'VKN / TCKN', value: (c) => c.taxId || '' },
          { header: 'Vergi Dairesi', value: (c) => c.taxOffice || '' },
          { header: 'E-posta', value: (c) => c.email || '' },
          { header: 'Telefon', value: (c) => c.phone || '' },
          { header: 'Şehir', value: (c) => c.city || '' },
          { header: 'Durum', value: (c) => c.lifecycleStatus || 'active' },
          {
            header: 'Veri Kalitesi',
            value: (c) => `${c.dataQualityGrade || 'C'} (%${c.dataQualityScore || 50})`,
          },
          { header: 'Müşteri', value: (c) => Boolean(c.isCustomer) },
          { header: 'Tedarikçi', value: (c) => Boolean(c.isSupplier) },
        ],
        allContacts
      )
    }

    const [paginated, segments, paymentTerms, allStats] = await Promise.all([
      paginateQuery(query, parsePagination(request)),
      ContactSegment.query().where('is_active', true).orderBy('name', 'asc'),
      ContactPaymentTerm.query().where('is_active', true).orderBy('days', 'asc'),
      Contact.query().select(
        'id',
        'is_customer',
        'is_supplier',
        'lifecycle_status',
        'data_quality_score'
      ),
    ])

    const contacts = paginated.data.map((c) => ({
      id: c.id,
      bpCode: c.bpCode || `BP-${String(c.id).padStart(6, '0')}`,
      name: c.name,
      legalName: c.legalName,
      company: c.company,
      type: c.type,
      partnerCategory: c.partnerCategory || 'organization',
      email: c.email,
      phone: c.phone,
      city: c.city,
      address: c.address,
      website: c.website,
      taxId: c.taxId,
      taxOffice: c.taxOffice,
      isCustomer: Boolean(c.isCustomer),
      isSupplier: Boolean(c.isSupplier),
      lifecycleStatus: c.lifecycleStatus || 'active',
      riskLevel: c.riskLevel || 'low',
      creditLimit: Number(c.creditLimit || 0),
      dataQualityScore: Number(c.dataQualityScore || 50),
      dataQualityGrade: c.dataQualityGrade || 'C',
      segmentName: c.segment?.name || null,
      segmentColor: c.segment?.color || '#0f6cbd',
      paymentTermName: c.paymentTerm?.name || null,
      roles: c.roles?.filter((r) => r.isActive).map((r) => r.roleCode) || [],
      tags: c.tags
        ? c.tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
        : [],
    }))

    const summary = {
      total: allStats.length,
      customers: allStats.filter((c) => c.isCustomer).length,
      suppliers: allStats.filter((c) => c.isSupplier).length,
      blockedOrHold: allStats.filter(
        (c) => c.lifecycleStatus === 'on_hold' || c.lifecycleStatus === 'blocked'
      ).length,
    }

    return view.render('contacts::list', {
      contacts,
      pagination: paginated.meta,
      searchQuery,
      typeFilter,
      roleFilter,
      categoryFilter,
      segmentFilter,
      statusFilter,
      viewMode,
      segments,
      paymentTerms,
      summary,
      lifecycleDefs: PARTNER_LIFECYCLE_DEFINITIONS,
      roleDefs: CONTACT_ROLE_DEFINITIONS,
      categoryDefs: PARTNER_CATEGORY_DEFINITIONS,
    })
  }

  /**
   * Render full creation form (/contacts/create)
   */
  async create({ view }: HttpContext) {
    await contactBpService.ensureBaselineMasterData()
    const [segments, paymentTerms, parentOrganizations, settings] = await Promise.all([
      ContactSegment.query().where('is_active', true).orderBy('name', 'asc'),
      ContactPaymentTerm.query().where('is_active', true).orderBy('days', 'asc'),
      Contact.query()
        .whereIn('partner_category', ['organization', 'group'])
        .orderBy('name', 'asc')
        .limit(200),
      contactBpService.getSettings(),
    ])

    return view.render('contacts::form', {
      isNew: true,
      activeTab: 'general',
      contact: {
        isCustomer: true,
        isSupplier: false,
        type: 'company',
        partnerCategory: settings.defaultPartnerCategory || 'organization',
        currencyCode: settings.defaultCurrency || 'TRY',
        lifecycleStatus: 'draft',
        riskLevel: 'low',
        creditLimit: settings.defaultCreditLimit || 0,
        dataQualityScore: 0,
        dataQualityGrade: 'D',
        tags: [],
      },
      segments,
      paymentTerms,
      parentOrganizations,
      companies: [],
      allContacts: [],
      roles: [],
      addresses: [],
      bankAccounts: [],
      relationships: [],
      childContacts: [],
      companyViews: [],
      documents: [],
      activities: [],
      ledger: { ledgerItems: [], totalDebit: 0, totalCredit: 0, balance: 0, openInvoicesCount: 0 },
      quality: { score: 0, grade: 'D', missingItems: [] },
      allowedNextStates: [],
      lifecycleDefs: PARTNER_LIFECYCLE_DEFINITIONS,
      roleDefs: CONTACT_ROLE_DEFINITIONS,
      addressTypeDefs: ADDRESS_TYPE_DEFINITIONS,
      relationshipTypeDefs: RELATIONSHIP_TYPE_DEFINITIONS,
      documentTypeDefs: DOCUMENT_TYPE_DEFINITIONS,
      riskDefs: RISK_LEVEL_DEFINITIONS,
      categoryDefs: PARTNER_CATEGORY_DEFINITIONS,
    })
  }

  /**
   * Create Business Partner (/contacts POST)
   */
  async store({ request, response, session, auth }: HttpContext) {
    try {
      const { contact } = await contactBpService.createBusinessPartner(
        request.all(),
        auth?.user?.id || null,
        (request as unknown as { activeCompanyId?: number }).activeCompanyId || null
      )

      await audit.log({
        module: 'contacts',
        action: 'İş Ortağı Oluşturuldu',
        summary: `"${contact.name}" (${contact.bpCode || ''}) yeni iş ortağı olarak kaydedildi.`,
        entityType: 'contact',
        entityId: contact.id,
      })

      session.flash('success', `${contact.name} başarıyla iş ortağı rehberine kaydedildi.`)
      const redirectToCard = request.input('open_card') === '1'
      return response.redirect(redirectToCard ? `/contacts/${contact.id}` : '/contacts')
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'Kayıt oluşturulamadı.')
      return response.redirect().back()
    }
  }

  /**
   * 360° Business Partner Card (/contacts/:id)
   */
  async show({ view, params, request, response, session }: HttpContext) {
    await contactBpService.ensureBaselineMasterData()
    const contact = await Contact.query()
      .where('id', params.id)
      .preload('parent')
      .preload('segment')
      .preload('paymentTerm')
      .preload('roles')
      .preload('addresses', (q) => q.orderBy('is_primary', 'desc').orderBy('id', 'asc'))
      .preload('bankAccounts', (q) => q.orderBy('is_default', 'desc').orderBy('id', 'asc'))
      .preload('relationships', (q) => q.preload('targetContact'))
      .preload('companyViews', (q) => q.preload('paymentTermOverride'))
      .preload('documents', (q) => q.orderBy('created_at', 'desc'))
      .preload('activities', (q) => q.orderBy('created_at', 'desc').limit(30))
      .first()

    if (!contact) {
      session.flash('error', 'Aradığınız iş ortağı kaydı bulunamadı.')
      return response.redirect('/contacts')
    }

    const [
      segments,
      paymentTerms,
      parentOrganizations,
      childContacts,
      allContacts,
      companies,
      ledger,
    ] = await Promise.all([
      ContactSegment.query().where('is_active', true).orderBy('name', 'asc'),
      ContactPaymentTerm.query().where('is_active', true).orderBy('days', 'asc'),
      Contact.query()
        .whereNot('id', contact.id)
        .whereIn('partner_category', ['organization', 'group'])
        .orderBy('name', 'asc')
        .limit(200),
      Contact.query().where('parent_id', contact.id).orderBy('name', 'asc'),
      Contact.query().whereNot('id', contact.id).orderBy('name', 'asc').limit(200),
      Company.query().orderBy('name', 'asc'),
      contactGovernanceService.getLedgerData(contact.id),
    ])

    const quality = BusinessPartnerQualityEngine.evaluate({
      name: contact.name,
      legalName: contact.legalName,
      taxId: contact.taxId,
      taxOffice: contact.taxOffice,
      email: contact.email,
      phone: contact.phone,
      city: contact.city,
      address: contact.address,
      paymentTermId: contact.paymentTermId,
      segmentId: contact.segmentId,
      type: contact.type,
      addressesCount: contact.addresses.length,
      bankAccountsCount: contact.bankAccounts.length,
      verifiedDocumentsCount: contact.documents.filter((d) => d.verificationStatus === 'verified')
        .length,
      relationshipsCount: contact.relationships.length,
    })

    const currentStatus = contact.lifecycleStatus || 'active'
    const allowedNextStates = PartnerLifecycleEngine.getAllowedNextStates(currentStatus)
    const activeTab = request.input('tab', 'general')

    const companyMap = new Map(companies.map((c) => [c.id, c.name]))
    const companyViews = contact.companyViews.map((cv) => ({
      ...cv.serialize(),
      companyName: companyMap.get(cv.companyId) || `Şirket #${cv.companyId}`,
      paymentTermName: cv.paymentTermOverride?.name || null,
    }))

    return view.render('contacts::form', {
      isNew: false,
      activeTab,
      contact: {
        ...contact.serialize(),
        bpCode: contact.bpCode || `BP-${String(contact.id).padStart(6, '0')}`,
        isCustomer: Boolean(contact.isCustomer),
        isSupplier: Boolean(contact.isSupplier),
        useCreditLimit: Boolean(contact.useCreditLimit),
        eInvoiceRegistered: Boolean(contact.eInvoiceRegistered),
        eDispatchRegistered: Boolean(contact.eDispatchRegistered),
        creditLimit: Number(contact.creditLimit || 0),
        lifecycleStatus: currentStatus,
        riskLevel: contact.riskLevel || 'low',
        tags: contact.tags
          ? contact.tags
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean)
          : [],
        tagsRaw: contact.tags || '',
        parentName: contact.parent?.name || null,
        segmentName: contact.segment?.name || null,
        paymentTermName: contact.paymentTerm?.name || null,
      },
      segments,
      paymentTerms,
      parentOrganizations,
      childContacts,
      allContacts,
      companies,
      roles: contact.roles,
      addresses: contact.addresses,
      bankAccounts: contact.bankAccounts,
      relationships: contact.relationships,
      companyViews,
      documents: contact.documents,
      activities: contact.activities,
      ledger,
      quality,
      allowedNextStates,
      lifecycleDefs: PARTNER_LIFECYCLE_DEFINITIONS,
      roleDefs: CONTACT_ROLE_DEFINITIONS,
      addressTypeDefs: ADDRESS_TYPE_DEFINITIONS,
      relationshipTypeDefs: RELATIONSHIP_TYPE_DEFINITIONS,
      documentTypeDefs: DOCUMENT_TYPE_DEFINITIONS,
      riskDefs: RISK_LEVEL_DEFINITIONS,
      categoryDefs: PARTNER_CATEGORY_DEFINITIONS,
    })
  }

  /**
   * Update Business Partner (/contacts/:id POST)
   */
  async update({ request, params, response, session, auth }: HttpContext) {
    const contact = await Contact.find(params.id)
    if (!contact) {
      session.flash('error', 'Güncellenecek iş ortağı kaydı bulunamadı.')
      return response.redirect('/contacts')
    }

    try {
      await contactBpService.updateBusinessPartner(contact, request.all(), auth?.user?.id || null)
      await audit.log({
        module: 'contacts',
        action: 'İş Ortağı Güncellendi',
        summary: `"${contact.name}" cari bilgileri güncellendi.`,
        entityType: 'contact',
        entityId: contact.id,
      })
      session.flash('success', `${contact.name} bilgileri başarıyla güncellendi.`)
      const returnTo = request.input('return_tab')
      return response.redirect(
        returnTo ? `/contacts/${contact.id}?tab=${returnTo}` : `/contacts/${contact.id}`
      )
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'Güncelleme başarısız.')
      return response.redirect().back()
    }
  }

  /**
   * Delete Business Partner with Reference Guard (/contacts/:id/delete)
   */
  async destroy({ params, response, session }: HttpContext) {
    const contact = await Contact.find(params.id)
    if (!contact) {
      session.flash('error', 'Silinecek kişi bulunamadı.')
      return response.redirect('/contacts')
    }

    const { referenceGuard } = await import('../../../app/core/utils/reference_guard.ts')
    const blockingRefs = await referenceGuard.findBlockingReferences('contact', contact.id)
    if (blockingRefs.length > 0) {
      const refSummary = blockingRefs.map((b) => `${b.label} (${b.count})`).join(', ')
      session.flash(
        'error',
        `"${contact.name}" carisine ait ilişkili kayıtlar bulunduğu için bu kart silinemez: ${refSummary}. Bunun yerine "Arşivlendi" durumuna alabilirsiniz.`
      )
      return response.redirect(`/contacts/${contact.id}`)
    }

    const name = contact.name
    await contact.delete()

    await audit.log({
      module: 'contacts',
      action: 'Cari Silindi',
      summary: `"${name}" cari kartı rehberden silindi.`,
      entityType: 'contact',
      entityId: Number(params.id),
    })

    session.flash('success', `${name} rehberden silindi.`)
    return response.redirect('/contacts')
  }

  /**
   * Partner Ledger Statement (/contacts/:id/statement)
   */
  async statement({ params, view, response, session }: HttpContext) {
    const contact = await Contact.find(params.id)
    if (!contact) {
      session.flash('error', 'Cari hesap bulunamadı.')
      return response.redirect('/contacts')
    }

    const { ledgerItems, totalDebit, totalCredit, balance, openInvoicesCount } =
      await contactGovernanceService.getLedgerData(contact.id)

    return view.render('contacts::statement', {
      contact,
      ledgerItems,
      totalDebit,
      totalCredit,
      balance,
      openInvoicesCount,
    })
  }

  /**
   * Printable Partner Statement (/contacts/:id/statement/print)
   */
  async printStatement({ params, view, response, session }: HttpContext) {
    const contact = await Contact.find(params.id)
    if (!contact) {
      session.flash('error', 'Cari hesap bulunamadı.')
      return response.redirect('/contacts')
    }

    const { ledgerItems, totalDebit, totalCredit, balance, openInvoicesCount } =
      await contactGovernanceService.getLedgerData(contact.id)

    return view.render('contacts::statement_print', {
      contact,
      ledgerItems,
      totalDebit,
      totalCredit,
      balance,
      openInvoicesCount,
      printedAt: new Date().toLocaleString('tr-TR'),
    })
  }
}
