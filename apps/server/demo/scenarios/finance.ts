/** Finans: giderler, çek ve senetler, ödeme listesi, banka ekstresi, mutabakat, kasa sayımı ve kur değerlemesi. */
import * as finance from '@atlas/addon-finance/contracts'
import type { Demo } from '../demo.ts'
import type { SupplierKey } from '../setup/partners.ts'
import { expenseBill, settle } from '../trade.ts'

/** Aylık kira ve elektrik; son elektrik faturası ödenmemiştir */
export async function monthlyExpenses(d: Demo): Promise<void> {
  const { w } = d
  await w.at(-119, '15:00')
  const pettyCash = async (offset: number, amount: string, description: string) => {
    await w.at(offset, '15:30')
    const entry = await w.run(finance.CreateCashEntry, { type: 'out', date: w.day(offset), amount, description, cashboxId: d.company.cashbox }, 'finans')
    await w.act(finance.PostCashEntry, entry, {}, 'finans')
  }
  for (const [index, offset] of [-112, -82, -52, -22].entries()) {
    await w.at(offset, '10:30')
    await settle(d, 'out', await expenseBill(d, 'plaza', 'Fabrika ve ofis kirası', 95_000))
    await pettyCash(offset + 2, String(1450 + index * 210), 'Kargo ve kırtasiye')
    await w.at(offset + 6, '11:10')
    const power = await expenseBill(d, 'enerji', 'Elektrik tüketimi', 38_400 + index * 1_750)
    if (index < 3) await settle(d, 'out', power)
  }
}

/** Alınan çek ve senetler: portföyde, tahsilde, tahsil edilmiş ve karşılıksız */
export async function instruments(d: Demo): Promise<void> {
  const { w, partners, company } = d
  const bankId = (await w.ask(finance.GetTreasuryLookups, {})).banks[0]!.id
  const slip = async (type: finance.InstrumentSlipTypeDto, more: Partial<finance.CreateInstrumentSlipInput> = {}) => {
    const draft = await w.run(finance.CreateInstrumentSlip, { direction: 'received', kind: 'cheque', type, date: w.day(w.time.nowOffset), ...more }, 'finans')
    return w.act(finance.PostInstrumentSlip, draft, {}, 'finans')
  }
  await w.at(-68)
  const issued = await slip('issue', { direction: 'issued', partnerId: partners.koltuk, bankAccountId: company.bank, instruments: [{ serialNo: 'KZ-000101', dueDate: w.day(-11), amount: '60000' }, { serialNo: 'KZ-000102', dueDate: w.day(16), amount: '55000' }] })
  await w.at(-55)
  await slip('receive', { kind: 'note', partnerId: partners.anka, notes: 'Bayi senetleri', instruments: [-2, 28, 58].map((due, i) => ({ serialNo: `ANK-${i + 1}`, dueDate: w.day(due), amount: '35000', issuePlace: 'Ankara' })) })
  await w.at(-46)
  const marmara = await slip('receive', { partnerId: partners.marmara, instruments: [{ serialNo: 'MRL-4410', dueDate: w.day(-10), amount: '30000', bankId }, { serialNo: 'MRL-4411', dueDate: w.day(21), amount: '24000', bankId }] })
  await w.at(-40)
  const akdeniz = await slip('receive', { partnerId: partners.akdeniz, instruments: [{ serialNo: 'AKD-0907', dueDate: w.day(-21), amount: '90000', bankId }] })
  await w.at(-23)
  await slip('to_collection', { bankAccountId: company.bank, instrumentIds: [akdeniz.instruments[0]!.id, marmara.instruments[0]!.id] })
  await w.at(-20, '11:00')
  await slip('bounced', { instrumentIds: [akdeniz.instruments[0]!.id], notes: 'Karşılıksız çıktı' })
  await w.at(-11)
  await slip('collected', { direction: 'issued', bankAccountId: company.bank, instrumentIds: [issued.instruments[0]!.id] })
  await w.at(-9)
  await slip('collected', { bankAccountId: company.bank, instrumentIds: [marmara.instruments[0]!.id] })
}

/** Vadesi gelen tedarikçi borçları tek listeyle ödenir; bir sonraki liste taslaktır */
export async function paymentRuns({ w, company }: Demo): Promise<void> {
  await w.at(-15, '14:00')
  const run = await w.run(finance.CreatePaymentRun, { bankAccountId: company.bank, dueUntil: w.day(-15), date: w.day(-15) }, 'finans')
  await w.act(finance.PostPaymentRun, run, {}, 'finans')
  await w.at(0, '08:40')
  await w.run(finance.CreatePaymentRun, { bankAccountId: company.bank, dueUntil: w.day(20), date: w.day() }, 'finans')
}

/** Banka ekstresi: işlenen satırlar ve karar bekleyenler */
export async function bankStatement({ w, partners, company }: Demo): Promise<void> {
  await w.at(-3, '16:20')
  await w.run(finance.CreateBankRule, { field: 'description', pattern: 'hesap işletim', direction: 'out', action: 'entry', purpose: 'bank_fee', priority: 10, isActive: true }, 'finans')
  await w.run(finance.CreateBankRule, { field: 'name', pattern: 'ege yazılım', direction: 'in', action: 'partner', partnerId: partners.ege, priority: 20, isActive: true }, 'finans')
  const date = (offset: number) => w.day(offset).split('-').reverse().join('.')
  const content = [
    'Tarih;Açıklama;Tutar;Karşı IBAN;Dekont No',
    `${date(-6)};Hesap işletim ücreti;-420,00;;DK-7001`,
    `${date(-5)};EGE YAZILIM fatura ödemesi;40.000,00;;DK-7002`,
    `${date(-4)};Gelen EFT açıklamasız;12.500,00;;DK-7003`,
    `${date(-4)};Üye iş yeri komisyonu;-318,40;;DK-7004`,
  ].join('\n')
  const { id } = await w.run(finance.ImportBankStatement, { bankAccountId: company.bank, fileName: `ekstre-${w.day(-3)}.csv`, content }, 'finans')
  const { lines } = await w.ask(finance.GetBankStatement, { id })
  const line = (text: string) => lines.find((l) => l.description.toLocaleLowerCase('tr').includes(text))!
  await w.act(finance.MatchBankLine, line('hesap işletim'), { target: { kind: 'entry', description: 'Hesap işletim ücreti', purpose: 'bank_fee' } }, 'finans')
  await w.act(finance.MatchBankLine, line('ege yazılım'), { target: { kind: 'payment', partnerId: partners.ege } }, 'finans')
}

/** Cari mutabakat mektupları: mutabık, itirazlı ve yanıt bekleyen */
export async function balanceLetters({ w, partners }: Demo): Promise<void> {
  await w.at(-25, '10:00')
  const date = w.day(-26)
  const keys: ReadonlyArray<'marmara' | 'anka' | SupplierKey> = ['marmara', 'anka', 'koltuk', 'panel']
  await w.run(finance.CreateBalanceLetters, { date, partnerIds: keys.map((k) => partners[k]) }, 'finans')
  await w.at(-21, '10:00')
  const letters = await w.ask(finance.ListBalanceLetters, {})
  const of = (key: 'marmara' | 'koltuk') => letters.find((l) => l.partnerId === partners[key])!
  await w.act(finance.AnswerBalanceLetter, of('marmara'), { status: 'agreed', note: 'Kaşeli yanıt geldi' }, 'finans')
  await w.act(finance.AnswerBalanceLetter, of('koltuk'), { status: 'disputed', answerBalance: '12500', note: 'Son faturayı kaydetmemişler' }, 'finans')
}

/** Kasa sayımı ve döviz hesaplarının dönem sonu değerlemesi */
export async function closings({ w, company }: Demo): Promise<void> {
  const offset = w.time.finishedMonths(-60).at(-1)!.end
  const revalue = async () => {
    await w.at(offset + 1, '18:30')
    await w.run(finance.PostFxRevaluation, { date: w.day(offset) }, 'finans')
  }
  const count = async () => {
    await w.at(-1, '18:10')
    const { balance } = await w.ask(finance.GetCashbox, { id: company.cashbox })
    await w.run(finance.CloseCashDay, { cashboxId: company.cashbox, date: w.day(-1), counted: (Number(balance) - 15).toFixed(2), note: 'Bozuk para farkı' }, 'finans')
  }
  // Ay başında çalıştırılan demoda değerleme bugüne düşer; sayımdan sonra yapılır.
  if (offset + 1 < 0) await revalue()
  await count()
  if (offset + 1 >= 0) await w.at(0, '08:00').then(() => w.run(finance.PostFxRevaluation, { date: w.day(offset) }, 'finans'))
}
