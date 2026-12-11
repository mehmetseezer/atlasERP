import type { HttpContext } from '@adonisjs/core/http'
import ContactSegment from '../models/contact_segment.ts'
import ContactPaymentTerm from '../models/contact_payment_term.ts'
import Contact from '../models/contact.ts'
import contactBpService from '../services/contact_bp_service.ts'

export default class ContactConfigController {
  // ── Partner Segments ───────────────────────────────────────────────────────
  async segments({ view }: HttpContext) {
    await contactBpService.ensureBaselineMasterData()
    const [segments, paymentTerms, contacts] = await Promise.all([
      ContactSegment.query().preload('defaultPaymentTerm').orderBy('name', 'asc'),
      ContactPaymentTerm.query().where('is_active', true).orderBy('days', 'asc'),
      Contact.query().select('id', 'segment_id'),
    ])

    const countMap = new Map<number, number>()
    for (const c of contacts) {
      if (c.segmentId) countMap.set(c.segmentId, (countMap.get(c.segmentId) || 0) + 1)
    }

    const enriched = segments.map((s) => ({
      ...s.serialize(),
      defaultPaymentTermName: s.defaultPaymentTerm?.name || '—',
      partnerCount: countMap.get(s.id) || 0,
    }))

    return view.render('contacts::segments', { segments: enriched, paymentTerms })
  }

  async storeSegment({ request, response, session }: HttpContext) {
    const code = String(request.input('code') || '')
      .trim()
      .toUpperCase()
    const name = String(request.input('name') || '').trim()
    if (!code || !name) {
      session.flash('error', 'Segment kodu ve adı zorunludur.')
      return response.redirect('/contacts/segments')
    }
    try {
      await ContactSegment.create({
        code,
        name,
        partnerScope: String(request.input('partner_scope') || 'all'),
        defaultPaymentTermId: request.input('default_payment_term_id')
          ? Number(request.input('default_payment_term_id'))
          : null,
        defaultCreditLimit: Number(request.input('default_credit_limit') || 0),
        color: String(request.input('color') || '#0f6cbd'),
        description: String(request.input('description') || '').trim() || null,
        isActive: true,
      })
      session.flash('success', `"${name}" segmenti oluşturuldu.`)
    } catch {
      session.flash('error', 'Bu segment kodu zaten kullanımda.')
    }
    return response.redirect('/contacts/segments')
  }

  async destroySegment({ params, response, session }: HttpContext) {
    const seg = await ContactSegment.find(params.id)
    if (seg) {
      await Contact.query().where('segment_id', seg.id).update({ segment_id: null })
      await seg.delete()
      session.flash('success', `"${seg.name}" segmenti silindi.`)
    }
    return response.redirect('/contacts/segments')
  }

  // ── Payment Terms ──────────────────────────────────────────────────────────
  async paymentTerms({ view }: HttpContext) {
    await contactBpService.ensureBaselineMasterData()
    const [terms, contacts] = await Promise.all([
      ContactPaymentTerm.query().orderBy('days', 'asc'),
      Contact.query().select('id', 'payment_term_id'),
    ])

    const countMap = new Map<number, number>()
    for (const c of contacts) {
      if (c.paymentTermId) countMap.set(c.paymentTermId, (countMap.get(c.paymentTermId) || 0) + 1)
    }

    const enriched = terms.map((t) => ({
      ...t.serialize(),
      partnerCount: countMap.get(t.id) || 0,
    }))

    return view.render('contacts::payment_terms', { terms: enriched })
  }

  async storePaymentTerm({ request, response, session }: HttpContext) {
    const code = String(request.input('code') || '')
      .trim()
      .toUpperCase()
    const name = String(request.input('name') || '').trim()
    if (!code || !name) {
      session.flash('error', 'Vade kodu ve adı zorunludur.')
      return response.redirect('/contacts/payment-terms')
    }
    try {
      const isDefault = request.input('is_default') === 'on' || request.input('is_default') === '1'
      if (isDefault) {
        await ContactPaymentTerm.query().update({ is_default: false })
      }
      await ContactPaymentTerm.create({
        code,
        name,
        days: Number(request.input('days') || 0),
        earlyDiscountPercent: Number(request.input('early_discount_percent') || 0),
        earlyDiscountDays: Number(request.input('early_discount_days') || 0),
        isDefault,
        isActive: true,
        description: String(request.input('description') || '').trim() || null,
      })
      session.flash('success', `"${name}" ödeme vadesi oluşturuldu.`)
    } catch {
      session.flash('error', 'Bu ödeme vadesi kodu zaten kullanımda.')
    }
    return response.redirect('/contacts/payment-terms')
  }

  async destroyPaymentTerm({ params, response, session }: HttpContext) {
    const term = await ContactPaymentTerm.find(params.id)
    if (term) {
      await Contact.query().where('payment_term_id', term.id).update({ payment_term_id: null })
      await term.delete()
      session.flash('success', `"${term.name}" ödeme vadesi silindi.`)
    }
    return response.redirect('/contacts/payment-terms')
  }
}
