import type { HttpContext } from '@adonisjs/core/http'
import ContactAddress from '../models/contact_address.ts'
import ContactBankAccount from '../models/contact_bank_account.ts'
import ContactRelationship from '../models/contact_relationship.ts'
import ContactCompanyView from '../models/contact_company_view.ts'
import ContactDocument from '../models/contact_document.ts'
import type {
  AddressType,
  ContactDocumentType,
  ContactRoleCode,
  RelationshipType,
} from '../constants.ts'
import contactBpService from '../services/contact_bp_service.ts'

export default class ContactSubresourceController {
  // ── BP Roles ───────────────────────────────────────────────────────────────
  async storeRole({ params, request, response, session }: HttpContext) {
    const roleCode = request.input('role_code') as ContactRoleCode
    if (!roleCode) {
      session.flash('error', 'Geçerli bir iş ortağı rolü seçin.')
      return response.redirect().back()
    }
    await contactBpService.addRole(Number(params.id), roleCode, request.input('notes'))
    session.flash('success', 'İş ortağı rolü eklendi.')
    return response.redirect(`/contacts/${params.id}?tab=general`)
  }

  async destroyRole({ params, response, session }: HttpContext) {
    await contactBpService.removeRole(Number(params.id), Number(params.roleId))
    session.flash('success', 'Rol kaldırıldı.')
    return response.redirect(`/contacts/${params.id}?tab=general`)
  }

  // ── Global Address Book ────────────────────────────────────────────────────
  async storeAddress({ params, request, response, session }: HttpContext) {
    const label = String(request.input('label') || '').trim()
    const addressLine1 = String(request.input('address_line_1') || '').trim()
    if (!label || !addressLine1) {
      session.flash('error', 'Adres başlığı ve açık adres zorunludur.')
      return response.redirect(`/contacts/${params.id}?tab=addresses`)
    }
    await contactBpService.addAddress(Number(params.id), {
      label,
      addressType: (request.input('address_type') || 'headquarters') as AddressType,
      isPrimary: request.input('is_primary') === 'on' || request.input('is_primary') === '1',
      country: String(request.input('country') || 'Türkiye').trim(),
      city: String(request.input('city') || '').trim() || null,
      district: String(request.input('district') || '').trim() || null,
      postalCode: String(request.input('postal_code') || '').trim() || null,
      addressLine1,
      addressLine2: String(request.input('address_line_2') || '').trim() || null,
      phone: String(request.input('phone') || '').trim() || null,
      email: String(request.input('email') || '').trim() || null,
      deliveryNotes: String(request.input('delivery_notes') || '').trim() || null,
    })
    session.flash('success', `"${label}" adresi eklendi.`)
    return response.redirect(`/contacts/${params.id}?tab=addresses`)
  }

  async destroyAddress({ params, response, session }: HttpContext) {
    const addr = await ContactAddress.query()
      .where('id', params.addressId)
      .where('contact_id', params.id)
      .first()
    if (addr) {
      await addr.delete()
      await contactBpService.recalculateQuality(Number(params.id))
    }
    session.flash('success', 'Adres kaydı silindi.')
    return response.redirect(`/contacts/${params.id}?tab=addresses`)
  }

  // ── Bank Accounts & IBAN ───────────────────────────────────────────────────
  async storeBank({ params, request, response, session }: HttpContext) {
    try {
      const bankName = String(request.input('bank_name') || '').trim()
      const iban = String(request.input('iban') || '').trim()
      if (!bankName || !iban) {
        session.flash('error', 'Banka adı ve IBAN zorunludur.')
        return response.redirect(`/contacts/${params.id}?tab=bank`)
      }
      await contactBpService.addBankAccount(Number(params.id), {
        bankName,
        branchName: String(request.input('branch_name') || '').trim() || null,
        branchCode: String(request.input('branch_code') || '').trim() || null,
        accountHolder: String(request.input('account_holder') || '').trim() || null,
        iban,
        swiftBic: String(request.input('swift_bic') || '').trim() || null,
        currencyCode: String(request.input('currency_code') || 'TRY').trim(),
        isDefault: request.input('is_default') === 'on' || request.input('is_default') === '1',
        isVerified: request.input('is_verified') === 'on' || request.input('is_verified') === '1',
        notes: String(request.input('notes') || '').trim() || null,
      })
      session.flash('success', 'Banka / IBAN hesabı doğrulandı ve kaydedildi.')
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'IBAN eklenemedi.')
    }
    return response.redirect(`/contacts/${params.id}?tab=bank`)
  }

  async destroyBank({ params, response, session }: HttpContext) {
    const acc = await ContactBankAccount.query()
      .where('id', params.bankId)
      .where('contact_id', params.id)
      .first()
    if (acc) {
      await acc.delete()
      await contactBpService.recalculateQuality(Number(params.id))
    }
    session.flash('success', 'Banka hesabı silindi.')
    return response.redirect(`/contacts/${params.id}?tab=bank`)
  }

  // ── Relationships & Hierarchy ──────────────────────────────────────────────
  async storeRelationship({ params, request, response, session }: HttpContext) {
    const targetId = Number(request.input('target_contact_id'))
    if (!targetId || targetId === Number(params.id)) {
      session.flash('error', 'Lütfen geçerli bir ilişkili kişi veya şirket seçin.')
      return response.redirect(`/contacts/${params.id}?tab=relationships`)
    }
    await ContactRelationship.create({
      sourceContactId: Number(params.id),
      targetContactId: targetId,
      relationshipType: (request.input('relationship_type') ||
        'contact_person') as RelationshipType,
      roleTitle: String(request.input('role_title') || '').trim() || null,
      isPrimary: request.input('is_primary') === 'on' || request.input('is_primary') === '1',
      notes: String(request.input('notes') || '').trim() || null,
    })
    session.flash('success', 'İş ortağı ilişkisi tanımlandı.')
    return response.redirect(`/contacts/${params.id}?tab=relationships`)
  }

  async destroyRelationship({ params, response, session }: HttpContext) {
    const rel = await ContactRelationship.query()
      .where('id', params.relId)
      .where('source_contact_id', params.id)
      .first()
    if (rel) await rel.delete()
    session.flash('success', 'İlişki kaldırıldı.')
    return response.redirect(`/contacts/${params.id}?tab=relationships`)
  }

  // ── Multi-Company Views (SAP Company Code) ─────────────────────────────────
  async storeCompanyView({ params, request, response, session }: HttpContext) {
    const companyId = Number(request.input('company_id'))
    if (!companyId) {
      session.flash('error', 'Lütfen bir şirket seçin.')
      return response.redirect(`/contacts/${params.id}?tab=companies`)
    }
    await contactBpService.addCompanyView(Number(params.id), {
      companyId,
      arAccountCode: String(request.input('ar_account_code') || '').trim() || null,
      apAccountCode: String(request.input('ap_account_code') || '').trim() || null,
      paymentTermOverrideId: request.input('payment_term_override_id')
        ? Number(request.input('payment_term_override_id'))
        : null,
      creditLimitOverride:
        request.input('credit_limit_override') !== '' &&
        request.input('credit_limit_override') !== null
          ? Number(request.input('credit_limit_override'))
          : null,
      isBlocked: request.input('is_blocked') === 'on' || request.input('is_blocked') === '1',
      blockReason: String(request.input('block_reason') || '').trim() || null,
    })
    session.flash('success', 'Şirket muhasebe ve ticari görünümü kaydedildi.')
    return response.redirect(`/contacts/${params.id}?tab=companies`)
  }

  async destroyCompanyView({ params, response, session }: HttpContext) {
    const cv = await ContactCompanyView.query()
      .where('id', params.viewId)
      .where('contact_id', params.id)
      .first()
    if (cv) await cv.delete()
    session.flash('success', 'Şirket görünümü kaldırıldı.')
    return response.redirect(`/contacts/${params.id}?tab=companies`)
  }

  // ── KYC & Compliance Documents ─────────────────────────────────────────────
  async storeDocument({ params, request, response, session, auth }: HttpContext) {
    const title = String(request.input('title') || '').trim()
    if (!title) {
      session.flash('error', 'Belge başlığı zorunludur.')
      return response.redirect(`/contacts/${params.id}?tab=documents`)
    }
    await contactBpService.addDocument(
      Number(params.id),
      {
        documentType: (request.input('document_type') || 'other') as ContactDocumentType,
        title,
        documentNumber: String(request.input('document_number') || '').trim() || null,
        issueDate: String(request.input('issue_date') || '').trim() || null,
        expiryDate: String(request.input('expiry_date') || '').trim() || null,
        verificationStatus: (request.input('verification_status') || 'pending') as
          'pending' | 'verified' | 'expired' | 'rejected',
        notes: String(request.input('notes') || '').trim() || null,
      },
      auth?.user?.id || null
    )
    session.flash('success', `"${title}" belgesi kaydedildi.`)
    return response.redirect(`/contacts/${params.id}?tab=documents`)
  }

  async verifyDocument({ params, request, response, session }: HttpContext) {
    const doc = await ContactDocument.query()
      .where('id', params.docId)
      .where('contact_id', params.id)
      .first()
    if (doc) {
      const status = request.input('status', 'verified') as 'verified' | 'rejected' | 'pending'
      doc.verificationStatus = status
      await doc.save()
      await contactBpService.recalculateQuality(Number(params.id))
      session.flash('success', 'Belge doğrulama durumu güncellendi.')
    }
    const backUrl = request.input('redirect_to') || `/contacts/${params.id}?tab=documents`
    return response.redirect(backUrl)
  }

  async destroyDocument({ params, response, session }: HttpContext) {
    const doc = await ContactDocument.query()
      .where('id', params.docId)
      .where('contact_id', params.id)
      .first()
    if (doc) {
      await doc.delete()
      await contactBpService.recalculateQuality(Number(params.id))
    }
    session.flash('success', 'Belge kaydı silindi.')
    return response.redirect(`/contacts/${params.id}?tab=documents`)
  }

  // ── 360° Activity Notes ────────────────────────────────────────────────────
  async storeActivity({ params, request, response, session, auth }: HttpContext) {
    const subject = String(request.input('subject') || '').trim()
    if (!subject) {
      session.flash('error', 'Aktivite başlığı zorunludur.')
      return response.redirect(`/contacts/${params.id}?tab=activities`)
    }
    await contactBpService.logActivity(
      Number(params.id),
      String(request.input('activity_type') || 'note'),
      subject,
      String(request.input('description') || '').trim() || null,
      auth?.user?.id || null
    )
    session.flash('success', 'Etkileşim kaydı zaman çizelgesine eklendi.')
    return response.redirect(`/contacts/${params.id}?tab=activities`)
  }
}
