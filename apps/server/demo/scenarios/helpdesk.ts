/** Destek: ekip, hizmet süreleri, bilgi bankası ve her durumdan talepler. */
import * as helpdesk from '@atlas/addon-helpdesk/contracts'
import type { Demo } from '../demo.ts'
import type { CustomerKey } from '../setup/partners.ts'

export async function helpdeskSetup({ w }: Demo): Promise<void> {
  await w.at(-117, '10:00')
  await w.run(helpdesk.LoadDefaultSlaPolicies, {})
  const team = await w.run(helpdesk.CreateTeam, { name: 'Satış sonrası destek', leadUserId: w.user('destek'), assignment: 'least_loaded', workStart: '09:00', workEnd: '18:00', active: true })
  for (const user of ['destek', 'destek2']) await w.run(helpdesk.CreateTeamMember, { teamId: team.id, userId: w.user(user), takesTickets: true })
  for (const [name, defaultPriority] of [['Teslimat ve sevkiyat', 'normal'], ['Garanti ve arıza', 'high'], ['Kurulum', 'normal'], ['Fatura ve ödeme', 'normal']] as const) await w.run(helpdesk.CreateCategory, { name, defaultTeamId: team.id, defaultPriority, active: true })
  await w.run(helpdesk.CreateMacro, { name: 'Fotoğraf iste', body: 'Merhaba, sorunu görebilmemiz için ürünün ve kutunun fotoğrafını paylaşır mısınız?', nextStatus: 'pending_customer', active: true })
  await w.run(helpdesk.CreateMacro, { name: 'Çözüldü bilgisi', body: 'Talebiniz sonuçlandı. Başka bir konu olursa bu e-postayı yanıtlayabilirsiniz.', nextStatus: 'resolved', active: true })
  const category = await w.ask(helpdesk.ListCategories, {})
  for (const [title, name, body] of [
    ['Koltuk yüksekliği ayarlanmıyor', 'Garanti ve arıza', 'Kolu yukarı çekerken koltuğa oturmayın. Kol boşa dönüyorsa amortisör değişir; garanti kapsamındadır.'],
    ['Masa ayağı nasıl terazilenir?', 'Kurulum', 'Her ayağın altındaki pabucu saat yönünde çevirin. Dört ayak yere değene kadar sırayla ayarlayın.'],
  ] as const) {
    const article = await w.run(helpdesk.CreateArticle, { title, body, categoryId: category.find((c) => c.name === name)!.id, isPublic: true })
    await w.act(helpdesk.PublishArticle, article)
  }
}

export async function tickets({ w, partners }: Demo): Promise<void> {
  const open = async (offset: number, time: string, customer: CustomerKey, subject: string, category: string, description: string, priority: 'normal' | 'high' | 'urgent' = 'normal', channel: 'web' | 'phone' | 'email' = 'phone') => {
    await w.at(offset, time)
    const categoryId = (await w.ask(helpdesk.ListCategories, {})).find((c) => c.name === category)!.id
    return (await w.run(helpdesk.CreateTicket, { subject, description, channel, partnerId: partners[customer], requesterName: 'Yetkili kişi', requesterEmail: `kisi.${customer}@ornek.test`, categoryId, priority }, 'destek')).id
  }
  const take = async (id: string, as = 'destek') => {
    const ticket = await w.ask(helpdesk.GetTicket, { id })
    if (ticket.status === 'new') await w.act(helpdesk.TakeTicket, ticket, {}, as)
  }
  const reply = (id: string, body: string, status?: 'pending_customer' | 'resolved', internal = false) => w.run(helpdesk.ReplyTicket, { id, body, ...(status ? { status } : {}), ...(internal ? { internal } : {}) }, 'destek')

  const setup = await open(-72, '10:05', 'delta', 'Dört masanın terazisi bozuk', 'Kurulum', 'Kurulumdan sonra dört masa sallanıyor.')
  await w.at(-72, '10:40')
  await take(setup)
  await reply(setup, 'Yarın sabah ekibimiz gelip ayarlayacak.')
  await w.at(-71, '15:00')
  await w.run(helpdesk.LogTicketTime, { id: setup, workDate: w.day(-71), hours: '1.5', description: 'Yerinde ayar', billable: false }, 'destek')
  await reply(setup, 'Masalar terazilendi, iyi çalışmalar.', 'resolved')
  await w.at(-70, '09:30')
  await w.run(helpdesk.RecordSurvey, { id: setup, score: 5, comment: 'Aynı gün döndüler' })
  await w.step(helpdesk.CloseTicket, helpdesk.GetTicket, setup, {}, 'destek')

  const broken = await open(-37, '11:20', 'ege', 'İki koltuğun kolçağı kırık geldi', 'Garanti ve arıza', 'Kutudan çıkan iki gri koltuğun kolçağı kırık.', 'high')
  await w.at(-37, '11:45')
  await take(broken)
  await reply(broken, 'Fotoğraf paylaşır mısınız?', 'pending_customer')
  await w.at(-35, '09:50')
  await w.step(helpdesk.ResumeTicket, helpdesk.GetTicket, broken, {}, 'destek')
  await reply(broken, 'İade kaydı satış ekibinde, kalite birimi inceliyor.', undefined, true)
  await w.at(-32, '16:00')
  await reply(broken, 'İki koltuk için iade faturası düzenlendi.', 'resolved')
  await w.run(helpdesk.RecordSurvey, { id: broken, score: 3, comment: 'Çözüldü ama kutu daha sağlam olmalı' })

  const invoice = await open(-13, '14:00', 'marmara', 'Fatura adresi yanlış yazılmış', 'Fatura ve ödeme', 'Faturada eski adresimiz var.', 'normal', 'web')
  await w.at(-12, '10:00')
  await take(invoice)
  await reply(invoice, 'Yeni adresinizi vergi levhanızla birlikte iletir misiniz?', 'pending_customer')

  // Yanıt süresi aşılmış acil talep
  await open(-2, '09:15', 'bilim', 'Raf bağlantısı gevşek, güvenli değil', 'Garanti ve arıza', 'Kütüphanedeki örnek rafın üst bağlantısı oynuyor.', 'urgent')
  const drawer = await open(-1, '10:30', 'anka', 'Keson anahtarı eksik', 'Teslimat ve sevkiyat', 'Altı kesonun ikisinde anahtar yok.')
  await w.at(-1, '11:10')
  await take(drawer, 'destek2')
  await open(0, '08:35', 'delta', 'Ek dört koltuk için teslim tarihi', 'Teslimat ve sevkiyat', 'Yeni gelen çalışanlar için ne zaman teslim edebilirsiniz?', 'normal', 'web')
  await w.at(0, '08:50')
  await w.run(helpdesk.RunSweep, {})
}
