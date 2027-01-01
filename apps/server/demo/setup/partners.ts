/** Müşteriler ve tedarikçiler. Her birinin demoda ayrı bir hikâyesi vardır; adlar ve kimlik numaraları uydurmadır. */
import * as base from '@atlas/addon-base/contracts'
import * as contacts from '@atlas/addon-contacts/contracts'
import type { World } from '../world.ts'
import type { Company } from './company.ts'
import { demoIban, demoTckn, demoVkn } from './identifiers.ts'

export type CustomerKey = 'delta' | 'marmara' | 'ege' | 'akdeniz' | 'anka' | 'bilim' | 'nordwind' | 'ayse' | 'perakende'
export type SupplierKey = 'panel' | 'metal' | 'hirdavat' | 'koltuk' | 'aydinlatma' | 'boya' | 'shenzhen' | 'yakit' | 'servis' | 'enerji' | 'plaza' | 'makine' | 'sigorta' | 'fuar' | 'gumruk' | 'nakliye' | 'soforOrtak'
export type Partners = Readonly<Record<CustomerKey | SupplierKey, string>>

interface Entry {
  readonly name: string
  readonly shortName: string
  readonly city: string
  readonly role: 'customer' | 'supplier'
  readonly group: 'KURUMSAL' | 'BAYI' | 'MALZEME' | 'HIZMET'
  readonly term: keyof Company['terms']
  readonly person?: readonly [name: string, title: string]
  readonly more?: Partial<contacts.PartnerInput>
  readonly limit?: string
}

const ENTRIES: Readonly<Record<CustomerKey | SupplierKey, Entry>> = {
  delta: { name: 'Delta Gıda Sanayi A.Ş.', shortName: 'Delta Gıda', city: 'TR-34', role: 'customer', group: 'KURUMSAL', term: 'net30', person: ['Ali Demir', 'İdari işler müdürü'], limit: '6000000' },
  marmara: { name: 'Marmara Lojistik A.Ş.', shortName: 'Marmara Lojistik', city: 'TR-41', role: 'customer', group: 'KURUMSAL', term: 'split', person: ['Sibel Aras', 'Satın alma sorumlusu'], limit: '3000000' },
  ege: { name: 'Ege Yazılım Ltd. Şti.', shortName: 'Ege Yazılım', city: 'TR-35', role: 'customer', group: 'KURUMSAL', term: 'net30', person: ['Barış Tekin', 'Ofis yöneticisi'], limit: '2500000' },
  akdeniz: { name: 'Akdeniz Otelcilik A.Ş.', shortName: 'Akdeniz Otel', city: 'TR-07', role: 'customer', group: 'KURUMSAL', term: 'net30', person: ['Nil Soylu', 'Muhasebe müdürü'], limit: '250000' },
  anka: { name: 'Anka Mimarlık ve Dekorasyon Ltd. Şti.', shortName: 'Anka Mimarlık', city: 'TR-06', role: 'customer', group: 'BAYI', term: 'net60', person: ['Umut Eren', 'Kurucu ortak'], limit: '3000000' },
  bilim: { name: 'Bilim Eğitim Kurumları A.Ş.', shortName: 'Bilim Koleji', city: 'TR-16', role: 'customer', group: 'KURUMSAL', term: 'net30', person: ['Hale Gün', 'Genel sekreter'], limit: '3000000' },
  nordwind: { name: 'Nordwind Büromöbel GmbH', shortName: 'Nordwind', city: '', role: 'customer', group: 'BAYI', term: 'net60', person: ['Jonas Weber', 'Einkauf'], more: { countryCode: 'DE', foreignTaxId: 'DE100000001', currencyCode: 'EUR' } },
  ayse: { name: 'Ayşe Nur Yılmaz', shortName: 'Ayşe Nur Yılmaz', city: 'TR-34', role: 'customer', group: 'KURUMSAL', term: 'cash', more: { kind: 'person', nationalId: demoTckn(11) } },
  perakende: { name: 'Mağaza perakende satışları', shortName: 'Perakende', city: 'TR-34', role: 'customer', group: 'KURUMSAL', term: 'cash' },
  panel: { name: 'Orman Panel Sanayi A.Ş.', shortName: 'Orman Panel', city: 'TR-14', role: 'supplier', group: 'MALZEME', term: 'net60', person: ['Rıza Orman', 'Satış müdürü'] },
  metal: { name: 'Çelikform Metal Ltd. Şti.', shortName: 'Çelikform', city: 'TR-41', role: 'supplier', group: 'MALZEME', term: 'net30', person: ['Fatma Çınar', 'Sipariş takip'] },
  hirdavat: { name: 'Bağlantı Hırdavat Ltd. Şti.', shortName: 'Bağlantı Hırdavat', city: 'TR-34', role: 'supplier', group: 'MALZEME', term: 'net30' },
  koltuk: { name: 'Konfor Koltuk San. A.Ş.', shortName: 'Konfor Koltuk', city: 'TR-16', role: 'supplier', group: 'MALZEME', term: 'net30', person: ['Levent Ak', 'Bölge satış'] },
  aydinlatma: { name: 'Işık Aydınlatma Ltd. Şti.', shortName: 'Işık Aydınlatma', city: 'TR-34', role: 'supplier', group: 'MALZEME', term: 'net30' },
  boya: { name: 'Renk Elektrostatik Boya Ltd. Şti.', shortName: 'Renk Boya (fason)', city: 'TR-41', role: 'supplier', group: 'HIZMET', term: 'net30' },
  shenzhen: { name: 'Shenzhen Office Parts Co. Ltd.', shortName: 'Shenzhen Parts', city: '', role: 'supplier', group: 'MALZEME', term: 'net30', more: { countryCode: 'CN', foreignTaxId: 'CN100000001', currencyCode: 'USD' } },
  yakit: { name: 'Petrol Yolu Akaryakıt A.Ş.', shortName: 'Petrol Yolu', city: 'TR-34', role: 'supplier', group: 'HIZMET', term: 'cash' },
  servis: { name: 'Usta Oto Servis Ltd. Şti.', shortName: 'Usta Oto', city: 'TR-34', role: 'supplier', group: 'HIZMET', term: 'cash' },
  enerji: { name: 'Şehir Enerji Dağıtım A.Ş.', shortName: 'Şehir Enerji', city: 'TR-34', role: 'supplier', group: 'HIZMET', term: 'cash' },
  plaza: { name: 'Plaza Gayrimenkul Yönetim A.Ş.', shortName: 'Plaza Yönetim', city: 'TR-34', role: 'supplier', group: 'HIZMET', term: 'cash' },
  makine: { name: 'Teknik Makine Pazarlama A.Ş.', shortName: 'Teknik Makine', city: 'TR-16', role: 'supplier', group: 'HIZMET', term: 'net60' },
  sigorta: { name: 'Kalkan Sigorta Aracılık Ltd. Şti.', shortName: 'Kalkan Sigorta', city: 'TR-34', role: 'supplier', group: 'HIZMET', term: 'cash' },
  fuar: { name: 'Mobilya Fuarı Organizasyon A.Ş.', shortName: 'Mobilya Fuarı', city: 'TR-34', role: 'supplier', group: 'HIZMET', term: 'cash' },
  gumruk: { name: 'Liman Gümrük ve Nakliye Ltd. Şti.', shortName: 'Liman Gümrük', city: 'TR-41', role: 'supplier', group: 'HIZMET', term: 'net30' },
  nakliye: { name: 'Körfez Taşımacılık Ltd. Şti.', shortName: 'Körfez Taşımacılık', city: 'TR-41', role: 'supplier', group: 'HIZMET', term: 'net30', person: ['Serkan Bulut', 'Operasyon'] },
  soforOrtak: { name: 'Kadir Uçar', shortName: 'Kadir Uçar Nakliyat', city: 'TR-16', role: 'supplier', group: 'HIZMET', term: 'cash', more: { kind: 'person', nationalId: demoTckn(62) } },
}

export async function setupPartners(w: World, company: Company): Promise<Partners> {
  const groups: Record<string, string> = {}
  for (const [code, name] of [['KURUMSAL', 'Kurumsal müşteriler'], ['BAYI', 'Bayiler'], ['MALZEME', 'Malzeme tedarikçileri'], ['HIZMET', 'Hizmet tedarikçileri']] as const)
    groups[code] = (await w.run(contacts.CreatePartnerGroup, { code, name })).id
  const segment = (await w.run(contacts.CreateSegment, { name: 'Anahtar müşteri', description: 'Yılda birden çok proje ya da sipariş veren müşteriler' })).id

  const ids: Partial<Record<CustomerKey | SupplierKey, string>> = {}
  let serial = 20
  for (const [key, e] of Object.entries(ENTRIES) as Array<[CustomerKey | SupplierKey, Entry]>) {
    serial++
    const kind = e.more?.kind ?? 'company'
    const domestic = !e.more?.countryCode
    const office = domestic ? (await w.ask(base.ListTaxOffices, { cityCode: e.city }))[0]?.id : undefined
    const { id } = await w.run(contacts.CreatePartner, {
      kind,
      name: e.name,
      shortName: e.shortName,
      countryCode: 'TR',
      roles: [e.role],
      groupId: groups[e.group]!,
      ...(domestic && kind === 'company' ? { taxNumber: demoVkn(serial), taxOfficeId: office! } : {}),
      ...(e.role === 'customer' ? { paymentTermCustomerId: company.terms[e.term], salesRepUserId: w.user('temsilci') } : { paymentTermSupplierId: company.terms[e.term] }),
      ...(key === 'delta' || key === 'anka' ? { segmentIds: [segment] } : {}),
      email: `${key}@ornek.test`,
      phone: `+90 212 555 ${String(1000 + serial).slice(0, 2)} ${String(serial).padStart(2, '0')}`,
      ...e.more,
    })
    const district = domestic ? (await w.ask(base.ListDistricts, { cityCode: e.city }))[0]?.id : undefined
    const address = { partnerId: id, countryCode: e.more?.countryCode ?? 'TR', line1: `Örnek Mahallesi ${serial}. Sokak No: ${serial % 9 + 1}`, ...(domestic ? { cityCode: e.city, districtId: district! } : {}) }
    await w.run(contacts.SavePartnerAddress, { ...address, type: 'invoice', name: 'Merkez', isDefault: true })
    if (e.role === 'customer') await w.run(contacts.SavePartnerAddress, { ...address, type: 'delivery', name: 'Sevk adresi', line1: `${address.line1}, Depo girişi`, deliveryNotes: 'Teslimattan bir saat önce arayın' })
    if (e.person)
      await w.run(contacts.SavePartnerPerson, { partnerId: id, name: e.person[0], title: e.person[1], email: `kisi.${key}@ornek.test`, isPrimary: true, roles: ['purchasing'] })
    if (e.role === 'supplier') await w.run(contacts.SavePartnerBankAccount, { partnerId: id, iban: demoIban(serial), currencyCode: 'TRY', isDefault: true })
    if (e.limit) await w.run(contacts.SetPartnerCreditLimit, { id, creditLimit: e.limit, currency: 'TRY' })
    ids[key] = id
  }
  return ids as Partners
}
