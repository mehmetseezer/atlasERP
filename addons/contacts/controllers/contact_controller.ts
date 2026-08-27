import type { HttpContext } from '@adonisjs/core/http'

export default class ContactController {
  async index({ view }: HttpContext) {
    const contacts = [
      { id: 1, name: 'Mehmet Yılmaz', company: 'Atlas Teknoloji', type: 'company', email: 'mehmet@atlas.dev', phone: '+90 532 111 2233', city: 'İstanbul', tags: ['Müşteri'] },
      { id: 2, name: 'Ayşe Demir', company: 'Demir İnşaat', type: 'company', email: 'ayse@demirinş.com', phone: '+90 535 222 3344', city: 'Ankara', tags: ['Tedarikçi'] },
      { id: 3, name: 'Can Özkan', company: null, type: 'individual', email: 'can@outlook.com', phone: '+90 541 333 4455', city: 'İzmir', tags: ['Müşteri', 'VIP'] },
      { id: 4, name: 'Elif Kaya', company: 'Kaya Lojistik', type: 'company', email: 'elif@kayalog.com', phone: '+90 544 444 5566', city: 'Bursa', tags: ['Tedarikçi'] },
      { id: 5, name: 'Burak Arslan', company: 'Arslan Yazılım', type: 'company', email: 'burak@arslanyazilim.com', phone: '+90 555 666 7788', city: 'Antalya', tags: ['Müşteri'] },
      { id: 6, name: 'Deniz Şahin', company: null, type: 'individual', email: 'deniz@gmail.com', phone: '+90 538 777 8899', city: 'İstanbul', tags: ['Müşteri'] },
    ]

    return view.render('contacts::list', { contacts })
  }

  async create({ view }: HttpContext) {
    return view.render('contacts::form', { contact: null })
  }

  async show({ view, params }: HttpContext) {
    const contact = {
      id: params.id,
      name: 'Mehmet Yılmaz',
      company: 'Atlas Teknoloji',
      type: 'company',
      email: 'mehmet@atlas.dev',
      phone: '+90 532 111 2233',
      city: 'İstanbul',
      address: 'Levent Mah. No:42',
      website: 'https://atlas.dev',
      taxId: '1234567890',
      tags: ['Müşteri'],
      notes: 'Önemli iş ortağı',
    }

    return view.render('contacts::form', { contact })
  }
}
