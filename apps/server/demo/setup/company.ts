/** Demo şirketi, kullanıcıları ve ortak finans tanımları. */
import sharp from 'sharp'
import * as accounting from '@atlas/addon-accounting/contracts'
import * as base from '@atlas/addon-base/contracts'
import * as finance from '@atlas/addon-finance/contracts'
import type { World } from '../world.ts'
import { demoIban, demoVkn } from './identifiers.ts'

export const DEMO_PASSWORD = 'Demo-Sirket-26'
export const DEMO_ADMIN = 'yonetici@demo.test'

/** Kısa ad, ad soyad, roller. E-posta `<kısa ad>@demo.test`. */
export const STAFF: ReadonlyArray<readonly [key: string, name: string, ...roles: string[]]> = [
  ['satis', 'Selin Kaya', 'Satış yöneticisi'],
  ['temsilci', 'Emre Yıldız', 'Satış temsilcisi'],
  ['satinalma', 'Burak Şahin', 'Satın alma uzmanı'],
  ['depo', 'Hasan Demir', 'Depo sorumlusu', 'Filo sorumlusu'],
  ['uretim', 'Ayşe Çelik', 'Üretim planlamacı'],
  ['operator', 'Murat Koç', 'Üretim operatörü'],
  ['bakim', 'Kemal Aydın', 'Bakım planlamacı'],
  ['teknisyen', 'Orhan Polat', 'Bakım teknisyeni'],
  ['kalite', 'Zeynep Acar', 'Kalite sorumlusu'],
  ['finans', 'Elif Öztürk', 'Finans uzmanı'],
  ['muhasebe', 'Gökhan Er', 'Muhasebeci'],
  ['ik', 'Derya Aksoy', 'İK uzmanı', 'Bordro uzmanı'],
  ['proje', 'Can Yalçın', 'Proje yöneticisi'],
  ['destek', 'Merve Tunç', 'Destek temsilcisi'],
  ['destek2', 'Onur Kılıç', 'Destek temsilcisi'],
  ['magaza', 'Tolga Uçar', 'Mağaza müdürü'],
  ['kasiyer', 'Buse Kara', 'Kasiyer'],
  ['surucu', 'Veli Doğan', 'Sürücü'],
  ['nakliye', 'Serap Tan', 'Nakliye sorumlusu'],
]

export interface Company {
  readonly vat20: string
  readonly vat10: string
  readonly terms: { readonly cash: string; readonly net30: string; readonly net60: string; readonly split: string }
  readonly bank: string
  readonly euroBank: string
  readonly posBank: string
  readonly cashbox: string
  readonly storeCashbox: string
}

/** Belge çıktılarının antetinde görünen örnek logo */
const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="200" viewBox="0 0 720 200">
  <rect x="10" y="20" width="160" height="160" rx="28" fill="#1f4e79"/>
  <path d="M55 140V60l70 80V60" fill="none" stroke="#fff" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M205 60h480M205 100h360M205 140h240" stroke="#e08a1e" stroke-width="16" stroke-linecap="round"/>
</svg>`

export async function setupCompany(w: World): Promise<Company> {
  const { companyId, userId } = await w.run(base.SetupInstallation, {
    company: {
      code: 'DEMO',
      legalName: 'Kuzey Ofis Mobilya Sanayi ve Ticaret A.Ş. (Demo)',
      tradeName: 'Kuzey Ofis',
      taxNumber: demoVkn(1),
      taxOffice: 'Kadıköy',
      address: 'Örnek Sanayi Bölgesi 3. Cadde No: 12, Tuzla / İstanbul',
      phone: '+90 216 555 01 00',
      email: 'bilgi@demo.test',
    },
    admin: { name: 'Deniz Arslan', email: DEMO_ADMIN, password: DEMO_PASSWORD },
  })
  w.companyId = companyId
  w.users.yonetici = userId

  await w.run(base.SetCompanyLogo, { id: companyId, name: 'kuzey-ofis.png', data: new Uint8Array(await sharp(Buffer.from(LOGO)).png().toBuffer()) })
  await w.run(base.AddBusinessRoles, {})
  const roles = new Map((await w.ask(base.ListRoles, {})).map((r) => [r.name, r.id]))
  for (const [key, name, ...wanted] of STAFF) {
    const roleIds = [...wanted, 'Çalışan (self servis)'].map((r) => {
      const id = roles.get(r)
      if (!id) throw new Error(`rol bulunamadı: ${r}`)
      return id
    })
    w.users[key] = (await w.run(base.CreateUser, { name, email: `${key}@demo.test`, password: DEMO_PASSWORD, roleIds })).id
  }

  const taxes = await w.ask(base.ListTaxes, { type: 'vat' })
  const vat = (percent: number) => {
    const tax = taxes.find((t) => t.isActive && t.scope === 'both' && t.rate.numerator * 100 === percent * t.rate.denominator)
    if (!tax) throw new Error(`KDV %${percent} tanımı yok`)
    return tax.id
  }
  const term = async (name: string, ...lines: Array<{ percent: string; days: number }>) => (await w.run(base.CreatePaymentTerm, { name, lines })).id
  const terms = {
    cash: await term('Demo peşin', { percent: '100', days: 0 }),
    net30: await term('Demo 30 gün', { percent: '100', days: 30 }),
    net60: await term('Demo 60 gün', { percent: '100', days: 60 }),
    split: await term('Demo %40 peşin, kalan 45 gün', { percent: '40', days: 0 }, { percent: '60', days: 45 }),
  }

  // Dönem geçen yıla uzanıyorsa iki mali yıl açılır.
  const years = new Set([w.day(-120), w.day(), w.day(60)].map((d) => Number(d.slice(0, 4))))
  for (const year of years) await w.run(accounting.OpenFiscalYear, { year, costSet: '7A' })
  await w.run(accounting.LoadDefaultMappingRules, {})
  await mapAccounts(w)

  // Kurlar uydurmadır; gerçek kur, uygulama açıkken TCMB'den gelir.
  for (let offset = -120; offset <= 0; offset += 7) {
    const drift = (120 + offset) * 0.018
    for (const [currencyCode, start] of [['USD', 41], ['EUR', 48]] as const)
      for (const [type, spread] of [['buying', 0], ['selling', 0.08]] as const)
        await w.run(base.SetCurrencyRate, { currencyCode, date: w.day(offset), type, rate: (start + drift + spread).toFixed(4) })
  }

  const account = async (code: string, name: string, more: Partial<finance.BankAccountInput> = {}) =>
    (await w.run(finance.CreateBankAccount, { code, name, iban: demoIban(100 + code.length + name.length), currencyCode: 'TRY', type: 'current', ...more })).id
  const cashbox = async (code: string, name: string, user: string) => (await w.run(finance.CreateCashbox, { code, name, currencyCode: 'TRY', responsibleUserId: w.user(user) })).id
  return {
    vat20: vat(20),
    vat10: vat(10),
    terms,
    bank: await account('BNK-TL', 'Demo Bankası vadesiz TL'),
    euroBank: await account('BNK-EUR', 'Demo Bankası vadesiz EUR', { currencyCode: 'EUR' }),
    posBank: await account('POS-1', 'Demo Bankası POS', { type: 'pos' }),
    cashbox: await cashbox('KASA', 'Merkez kasa', 'finans'),
    storeCashbox: await cashbox('KASA-MGZ', 'Mağaza kasası', 'magaza'),
  }
}

/** Şirkete göre değişen hesaplar, hazır kurallarda boş bırakılmıştır. */
async function mapAccounts(w: World): Promise<void> {
  for (const [accountRole, accountCode] of [['cash_entry_in', '501'], ['cash_entry_out', '770'], ['purchase_asset', '253']] as const) await w.run(accounting.CreateMappingRule, { accountRole, accountCode, isActive: true })
}
