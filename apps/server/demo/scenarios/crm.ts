/** CRM: adaydan fırsata, fırsattan teklife; kazanılan, kaybedilen ve takip bekleyen işler. */
import * as base from '@atlas/addon-base/contracts'
import * as crm from '@atlas/addon-crm/contracts'
import type { Demo } from '../demo.ts'
import { demoVkn } from '../setup/identifiers.ts'
import type { Line } from '../trade.ts'

export async function crmSetup({ w }: Demo): Promise<void> {
  await w.at(-120, '14:00')
  await w.run(crm.LoadDefaultSources, {})
  await w.run(crm.LoadDefaultLostReasons, {})
  await w.run(crm.LoadDefaultStages, {})
  const sources = await w.ask(crm.ListSources, {})
  const source = (code: string) => sources.find((s) => s.code === code)!.id
  for (const rule of [
    { name: 'Fuarda tanışılan', criterion: 'source', sourceId: source('FUAR'), points: 20 },
    { name: 'Referansla gelen', criterion: 'source', sourceId: source('REF'), points: 30 },
    { name: 'Büyük şirket', criterion: 'companySize', companySize: 'large', points: 25 },
    { name: 'Teknoloji sektörü', criterion: 'industry', industry: 'technology', points: 15 },
  ] as const) await w.run(crm.CreateScoringRule, { ...rule, active: true })
  const fair = await w.run(crm.CreateCampaign, { name: 'Ofis mobilyası fuarı', channel: 'fair', startsOn: w.day(-62), endsOn: w.day(-58), budget: '46000' }, 'satis')
  const email = await w.run(crm.CreateCampaign, { name: 'Yeni yıl ofis yenileme e-postası', channel: 'email', startsOn: w.day(-20), endsOn: w.day(25), budget: '8000' }, 'satis')
  await w.run(crm.CreateWebForm, { name: 'Teklif isteme formu', active: true, sourceId: source('WEB'), campaignId: email.id, ownerId: w.user('temsilci'), title: 'Ofisiniz için teklif alın', intro: 'Bir iş günü içinde ararız.', phoneField: 'required', askIndustry: true, askCompanySize: true, privacyText: 'Bilgileriniz yalnızca teklif hazırlamak için kullanılır.', askConsent: true }, 'satis')
  await w.at(-62)
  await w.act(crm.StartCampaign, fair, {}, 'satis')
  await w.at(-57)
  await w.step(crm.FinishCampaign, crm.GetCampaign, fair.id, {}, 'satis')
  await w.at(-20)
  await w.act(crm.StartCampaign, email, {}, 'satis')
}

type LeadStep = 'new' | 'contacted' | 'qualified' | 'disqualified'

/** Adaylar: yeni gelen, görüşülen, nitelenen ve elenen */
export async function leads({ w }: Demo): Promise<void> {
  const list: ReadonlyArray<readonly [offset: number, title: string, company: string, contact: string, source: string, industry: NonNullable<crm.LeadInput['industry']>, size: NonNullable<crm.LeadInput['companySize']>, step: LeadStep, message: string]> = [
    [-60, 'Kırk kişilik ofis yenileme', 'Vadi Sigorta A.Ş.', 'Cem Öz', 'FUAR', 'services', 'large', 'qualified', 'Mart ayında taşınıyorlar, yerleşim planı istiyorlar'],
    [-59, 'Showroom mobilyası', 'Mavi Seramik Ltd. Şti.', 'Pelin Su', 'FUAR', 'manufacturing', 'medium', 'disqualified', 'Yalnızca katalog istedi'],
    [-26, 'Toplantı odası takımı', 'Kare Mühendislik A.Ş.', 'Tarık Bal', 'REF', 'construction', 'medium', 'contacted', 'Delta Gıda önerdi'],
    [-14, 'Çağrı merkezi koltukları', 'Ses İletişim A.Ş.', 'Gizem Al', 'KMP', 'technology', 'large', 'contacted', 'Yüz yirmi koltuk, numune görmek istiyor'],
    [-3, 'Ev ofis masası', 'Berk Danışmanlık', 'Berk Usta', 'WEB', 'services', 'micro', 'new', 'İki masa, iki koltuk'],
    [-1, 'Şube açılışı', 'Hızlı Kargo A.Ş.', 'Derin Ay', 'TEL', 'logistics', 'large', 'new', 'Üç şube için liste gönderecek'],
  ]
  for (const [index, [offset, title, companyName, contactName, code, industry, companySize, step, message]] of list.entries()) {
    await w.at(offset, '11:40')
    const sourceId = (await w.ask(crm.ListSources, {})).find((s) => s.code === code)!.id
    const lead = await w.run(crm.CreateLead, { title, companyName, contactName, email: `aday${index + 1}@ornek.test`, phone: `+90 212 555 90 ${10 + index}`, industry, companySize, message, sourceId, ownerId: w.user('temsilci'), consentMarketing: index % 2 === 0 }, 'temsilci')
    if (step === 'new') continue
    await w.at(offset + 1, '10:20')
    await w.step(crm.ContactLead, crm.GetLead, lead.id, {}, 'temsilci')
    const call = await w.run(crm.CreateActivity, { kind: 'call', subject: `${companyName} ilk görüşme`, dueOn: w.day(offset + 1), ownerId: w.user('temsilci'), leadId: lead.id, durationMin: 15, outcome: message }, 'temsilci')
    await w.act(crm.CompleteActivity, call, {}, 'temsilci')
    if (step === 'qualified') {
      // Cariye dönüşecek adayın vergi bilgisi istenir
      const taxOfficeId = (await w.ask(base.ListTaxOffices, { cityCode: 'TR-34' }))[0]!.id
      await w.act(crm.UpdateLead, await w.ask(crm.GetLead, { id: lead.id }), { title, companyName, contactName, industry, companySize, sourceId, message, ownerId: w.user('temsilci'), taxNumber: demoVkn(60 + index), taxOfficeId }, 'temsilci')
      await w.step(crm.QualifyLead, crm.GetLead, lead.id, {}, 'temsilci')
    }
    if (step === 'disqualified') {
      const current = await w.ask(crm.GetLead, { id: lead.id })
      await w.act(crm.UpdateLead, current, { title, companyName, contactName, industry, companySize, sourceId, ownerId: w.user('temsilci'), disqualifyReason: 'Satın alma planı yok' }, 'temsilci')
      await w.step(crm.DisqualifyLead, crm.GetLead, lead.id, {}, 'temsilci')
    }
  }
}

/** Satış hunisi: her aşamada en az bir fırsat */
export async function opportunities({ w, partners, catalog }: Demo): Promise<void> {
  const open = async (offset: number, name: string, partnerId: string, stage: string, lines: readonly Line[], close: number) => {
    await w.at(offset, '14:10')
    const stageId = (await w.ask(crm.ListStages, {})).find((s) => s.code === stage)!.id
    const priced = lines.map(([key, qty, price]) => ({ variantId: catalog.variants[key], qty: String(qty), unitPrice: String(price) }))
    return w.run(crm.CreateOpportunity, { name, partnerId, stageId, ownerId: w.user('temsilci'), expectedClose: w.day(close), expectedRevenue: String(lines.reduce((sum, [, qty, price]) => sum + qty * price!, 0)), lines: priced }, 'temsilci')
  }
  const stage = async (id: string, code: string) => w.run(crm.MoveOpportunity, { id, stageId: (await w.ask(crm.ListStages, {})).find((s) => s.code === code)!.id }, 'temsilci')
  const plan = (opportunityId: string, kind: 'call' | 'meeting' | 'task', subject: string, due: number) => w.run(crm.CreateActivity, { kind, subject, dueOn: w.day(due), ownerId: w.user('temsilci'), opportunityId, ...(kind === 'meeting' ? { durationMin: 60 } : {}) }, 'temsilci')

  const won = await open(-93, 'Delta Gıda genel müdürlük katı', partners.delta, '20', [['masa', 24, 6350], ['koltukSiyah', 24, 8400]], -80)
  await w.at(-82, '15:00')
  await stage(won.id, '40')
  await w.step(crm.WinOpportunity, crm.GetOpportunity, won.id, {}, 'temsilci')

  const lost = await open(-53, 'Bilim Koleji sınıf mobilyası', partners.bilim, '30', [['dolap', 30, 8900], ['masa', 40, 6350]], -30)
  await w.at(-37, '15:00')
  const reason = (await w.ask(crm.ListLostReasons, {})).find((r) => r.code === 'FIYAT')!
  const current = await w.ask(crm.GetOpportunity, { id: lost.id })
  await w.act(crm.UpdateOpportunity, current, { name: current.name, partnerId: current.partnerId, stageId: current.stageId, ownerId: w.user('temsilci'), expectedRevenue: current.expectedRevenue!, expectedClose: current.expectedClose!, lostReasonId: reason.id, lostNote: 'Bütçe ikinci döneme kaldı', lines: current.lines.map((l) => ({ id: l.id, variantId: l.variantId, qty: l.qty, unitPrice: l.unitPrice })) }, 'temsilci')
  await w.step(crm.LoseOpportunity, crm.GetOpportunity, lost.id, {}, 'temsilci')

  const quoted = await open(-18, 'Marmara Lojistik Gebze şubesi', partners.marmara, '20', [['masa', 14, 6350], ['koltukSiyah', 14, 8400], ['dolap', 6, 8900]], 12)
  await w.at(-8, '16:00')
  await w.step(crm.QuoteOpportunity, crm.GetOpportunity, quoted.id, {}, 'temsilci')
  await stage(quoted.id, '30')
  await plan(quoted.id, 'call', 'Teklif için geri dönüş al', 1)

  const talks = await open(-24, 'Ege Yazılım yeni kat', partners.ege, '40', [['masa', 30, 6350], ['koltukGri', 30, 8400]], 6)
  await plan(talks.id, 'meeting', 'Fiyat ve teslim görüşmesi', 2)
  await plan(talks.id, 'task', 'Referans fotoğraflarını gönder', -2)

  const early = await open(-5, 'Akdeniz Otel lobi yenileme', partners.akdeniz, '10', [['toplanti', 2, 16500], ['koltukGri', 16, 8400]], 45)
  await plan(early.id, 'meeting', 'Yerinde ölçü alma', 5)
  await w.run(crm.CreateActivity, { kind: 'meeting', subject: 'Akdeniz Otel ödeme planı görüşmesi', dueOn: w.day(1), ownerId: w.user('yonetici'), opportunityId: early.id, durationMin: 45 })
  // Kapanış tarihi geçmiş fırsat: takip isteyen iş
  await open(-45, 'Anka Mimarlık proje paketi', partners.anka, '30', [['masa', 20, 5200], ['keson', 20, 3900]], -7)
}
