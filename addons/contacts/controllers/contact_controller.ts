import type { HttpContext } from '@adonisjs/core/http'
import Contact from '../models/contact.ts'

export default class ContactController {
  /**
   * List all contacts with optional search query
   */
  async index({ view, request }: HttpContext) {
    const q = request.input('q', '').trim()

    let query = Contact.query().orderBy('id', 'desc')

    if (q) {
      query = query.where((builder) => {
        builder
          .whereILike('name', `%${q}%`)
          .orWhereILike('company', `%${q}%`)
          .orWhereILike('email', `%${q}%`)
          .orWhereILike('phone', `%${q}%`)
          .orWhereILike('city', `%${q}%`)
      })
    }

    const rawContacts = await query
    const contacts = rawContacts.map((c) => ({
      id: c.id,
      name: c.name,
      company: c.company,
      type: c.type,
      email: c.email,
      phone: c.phone,
      city: c.city,
      tags: c.tags ? c.tags.split(',').map((t) => t.trim()) : [],
    }))

    return view.render('contacts::list', { contacts, searchQuery: q })
  }

  /**
   * Render create form
   */
  async create({ view }: HttpContext) {
    return view.render('contacts::form', { contact: null })
  }

  /**
   * Store a newly created contact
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
      isCustomer: true,
      isSupplier: false,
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
      tags: contact.tags ? contact.tags.split(',').map((t) => t.trim()) : [],
      notes: contact.notes,
    }

    return view.render('contacts::form', { contact: formatted })
  }

  /**
   * Update existing contact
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
    })

    await contact.save()

    session.flash('success', `${contact.name} bilgileri başarıyla güncellendi.`)
    return response.redirect(`/contacts`)
  }

  /**
   * Delete contact
   */
  async destroy({ params, response, session }: HttpContext) {
    const contact = await Contact.find(params.id)

    if (contact) {
      const name = contact.name
      await contact.delete()
      session.flash('success', `${name} rehberden silindi.`)
    } else {
      session.flash('error', 'Silinecek kişi bulunamadı.')
    }

    return response.redirect('/contacts')
  }
}
