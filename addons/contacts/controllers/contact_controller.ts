import type { HttpContext } from '@adonisjs/core/http'
import Contact from '../models/contact.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export default class ContactController {
  /**
   * List contacts with search & smart role filters (Odoo res.partner pattern)
   */
  async index({ view, request }: HttpContext) {
    const searchQuery = request.input('q', '').trim()
    const typeFilter = request.input('type', '')
    const roleFilter = request.input('role', 'all') // 'all' | 'customer' | 'supplier'

    let query = Contact.query().orderBy('name', 'asc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder
          .whereILike('name', `%${searchQuery}%`)
          .orWhereILike('company', `%${searchQuery}%`)
          .orWhereILike('email', `%${searchQuery}%`)
          .orWhereILike('phone', `%${searchQuery}%`)
          .orWhereILike('city', `%${searchQuery}%`)
      })
    }

    if (typeFilter && (typeFilter === 'individual' || typeFilter === 'company')) {
      query = query.where('type', typeFilter)
    }

    if (roleFilter === 'customer') {
      query = query.where('is_customer', true)
    } else if (roleFilter === 'supplier') {
      query = query.where('is_supplier', true)
    }

    const rawContacts = await query

    // Format contacts with array tags and boolean roles
    const contacts = rawContacts.map((c) => ({
      id: c.id,
      name: c.name,
      company: c.company,
      type: c.type,
      email: c.email,
      phone: c.phone,
      city: c.city,
      address: c.address,
      website: c.website,
      taxId: c.taxId,
      isCustomer: Boolean(c.isCustomer),
      isSupplier: Boolean(c.isSupplier),
      tags: c.tags
        ? c.tags.split(',').map((t) => t.trim()).filter((t) => t.length > 0)
        : [],
    }))

    return view.render('contacts::list', {
      contacts,
      searchQuery,
      typeFilter,
      roleFilter,
    })
  }

  /**
   * Render create form
   */
  async create({ view }: HttpContext) {
    return view.render('contacts::form', {
      contact: {
        isCustomer: true,
        isSupplier: false,
        type: 'individual',
      },
    })
  }

  /**
   * Save new contact + Otomatik Audit Log
   */
  async store({ request, response, session }: HttpContext) {
    const data = request.only([
      'name',
      'company',
      'type',
      'email',
      'phone',
      'city',
      'address',
      'website',
      'tax_id',
      'tags',
      'notes',
    ])

    if (!data.name || data.name.trim() === '') {
      session.flash('error', 'Lütfen geçerli bir kişi veya firma adı girin.')
      return response.redirect().back()
    }

    const isCustomer = request.input('is_customer') === 'on' || request.input('is_customer') === '1' || request.input('is_customer') === true
    const isSupplier = request.input('is_supplier') === 'on' || request.input('is_supplier') === '1' || request.input('is_supplier') === true

    const contact = await Contact.create({
      name: data.name.trim(),
      company: data.company ? data.company.trim() : null,
      type: data.type === 'company' ? 'company' : 'individual',
      email: data.email ? data.email.trim() : null,
      phone: data.phone ? data.phone.trim() : null,
      city: data.city ? data.city.trim() : null,
      address: data.address ? data.address.trim() : null,
      website: data.website ? data.website.trim() : null,
      taxId: data.tax_id ? data.tax_id.trim() : null,
      tags: data.tags ? data.tags.trim() : null,
      notes: data.notes ? data.notes.trim() : null,
      isCustomer,
      isSupplier,
    })

    const roles: string[] = []
    if (isCustomer) roles.push('Müşteri')
    if (isSupplier) roles.push('Tedarikçi')

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'contacts',
      action: 'Cari Eklendi',
      summary: `"${contact.name}" rehbere yeni cari kart olarak kaydedildi.`,
      details: `Roller: ${roles.join(', ') || 'Tanımsız'}, Şirket: ${contact.company || '—'}, Şehir: ${contact.city || '—'}`,
      entityType: 'contact',
      entityId: contact.id,
    })

    session.flash('success', `${contact.name} başarıyla rehbere kaydedildi.`)
    return response.redirect(`/contacts`)
  }

  /**
   * Render edit / show form
   */
  async show({ view, params, response, session }: HttpContext) {
    const contact = await Contact.find(params.id)

    if (!contact) {
      session.flash('error', 'Aradığınız kişi kaydı bulunamadı.')
      return response.redirect('/contacts')
    }

    const formatted = {
      id: contact.id,
      name: contact.name,
      company: contact.company,
      type: contact.type,
      email: contact.email,
      phone: contact.phone,
      city: contact.city,
      address: contact.address,
      website: contact.website,
      taxId: contact.taxId,
      isCustomer: Boolean(contact.isCustomer),
      isSupplier: Boolean(contact.isSupplier),
      tags: contact.tags ? contact.tags.split(',').map((t) => t.trim()) : [],
      notes: contact.notes,
    }

    return view.render('contacts::form', { contact: formatted })
  }

  /**
   * Update existing contact + Otomatik Audit Log
   */
  async update({ request, params, response, session }: HttpContext) {
    const contact = await Contact.find(params.id)

    if (!contact) {
      session.flash('error', 'Güncellenecek kişi kaydı bulunamadı.')
      return response.redirect('/contacts')
    }

    const data = request.only([
      'name',
      'company',
      'type',
      'email',
      'phone',
      'city',
      'address',
      'website',
      'tax_id',
      'tags',
      'notes',
    ])

    if (!data.name || data.name.trim() === '') {
      session.flash('error', 'Kişi adı boş bırakılamaz.')
      return response.redirect().back()
    }

    const isCustomer = request.input('is_customer') === 'on' || request.input('is_customer') === '1' || request.input('is_customer') === true
    const isSupplier = request.input('is_supplier') === 'on' || request.input('is_supplier') === '1' || request.input('is_supplier') === true

    contact.merge({
      name: data.name.trim(),
      company: data.company ? data.company.trim() : null,
      type: data.type === 'company' ? 'company' : 'individual',
      email: data.email ? data.email.trim() : null,
      phone: data.phone ? data.phone.trim() : null,
      city: data.city ? data.city.trim() : null,
      address: data.address ? data.address.trim() : null,
      website: data.website ? data.website.trim() : null,
      taxId: data.tax_id ? data.tax_id.trim() : null,
      tags: data.tags ? data.tags.trim() : null,
      notes: data.notes ? data.notes.trim() : null,
      isCustomer,
      isSupplier,
    })

    await contact.save()

    const roles: string[] = []
    if (isCustomer) roles.push('Müşteri')
    if (isSupplier) roles.push('Tedarikçi')

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'contacts',
      action: 'Cari Güncellendi',
      summary: `"${contact.name}" cari bilgileri güncellendi.`,
      details: `Roller: ${roles.join(', ') || 'Tanımsız'}, E-Posta: ${contact.email || '—'}, Şehir: ${contact.city || '—'}`,
      entityType: 'contact',
      entityId: contact.id,
    })

    session.flash('success', `${contact.name} bilgileri başarıyla güncellendi.`)
    return response.redirect(`/contacts`)
  }

  /**
   * Delete contact + Otomatik Audit Log
   */
  async destroy({ params, response, session }: HttpContext) {
    const contact = await Contact.find(params.id)

    if (contact) {
      const name = contact.name
      await contact.delete()

      // 📜 Çekirdek Loglama
      await audit.log({
        module: 'contacts',
        action: 'Cari Silindi',
        summary: `"${name}" cari kartı rehberden silindi.`,
        entityType: 'contact',
        entityId: Number(params.id),
      })

      session.flash('success', `${name} rehberden silindi.`)
    } else {
      session.flash('error', 'Silinecek kişi bulunamadı.')
    }

    return response.redirect('/contacts')
  }
}
