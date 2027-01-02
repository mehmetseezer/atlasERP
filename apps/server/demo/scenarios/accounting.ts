/** Muhasebe: masraf merkezleri, dönemsellik kaydı, vergi ve SGK ödemeleri, KDV mahsubu, vergi takvimi. */
import * as accounting from '@atlas/addon-accounting/contracts'
import * as finance from '@atlas/addon-finance/contracts'
import type { Demo } from '../demo.ts'
import { expenseBill, settle } from '../trade.ts'

export async function accountingSetup(d: Demo): Promise<void> {
  const { w } = d
  await w.at(-121, '13:00')
  const settings = await w.ask(accounting.GetAccountingSettings, {})
  await w.run(accounting.UpdateAccountingSettings, { version: settings.version, taxpayerType: 'corporate', withholdingFrequency: 'monthly', taxTrackingStart: w.time.finishedMonths(-118)[0]!.month, responsibleUserId: w.user('muhasebe') })
  const centers: Record<string, string> = {}
  for (const [code, name, type] of [['URT', 'Üretim', 'production'], ['STS', 'Satış ve mağaza', 'sales'], ['YNT', 'Yönetim', 'admin'], ['SRV', 'Montaj ve servis', 'service']] as const) centers[code] = (await w.run(accounting.CreateCostCenter, { code, name, type, isActive: true }, 'muhasebe')).id
  const month = (offset: number) => w.day(offset).slice(0, 7)
  await w.run(accounting.CreateRecurringEntry, { name: 'Yangın ve hırsızlık sigortası', kind: 'expense', accountFrom: '180', accountTo: '770', costCenterId: centers.YNT!, total: '84000', startMonth: month(-121), months: 12 }, 'muhasebe')

  const entry = async (offset: number, description: string, lines: accounting.JournalEntryInput['lines'], post = true) => {
    await w.at(offset, '16:00')
    const draft = await w.run(accounting.CreateJournalEntry, { type: 'general', date: w.day(offset), description, lines }, 'muhasebe')
    if (post) await w.act(accounting.PostJournalEntry, draft, {}, 'muhasebe')
  }
  // Para finanstan çıkar; muhasebe fişi yalnızca gideri ait olduğu hesaba ya da döneme taşır
  await w.at(-118, '15:30')
  await settle(d, 'out', await expenseBill(d, 'sigorta', 'Yıllık yangın ve hırsızlık poliçesi', 84_000, 'expense', { lines: [{ description: 'Yıllık yangın ve hırsızlık poliçesi', qty: '1', unitPrice: '84000', taxIds: [], accountRole: 'expense' }] }))
  await entry(-118, 'Yıllık sigorta poliçesi, gelecek aylara ait gider', [{ accountCode: '180', debit: '84000' }, { accountCode: '770', credit: '84000' }])
  await w.at(-60, '15:30')
  await settle(d, 'out', await expenseBill(d, 'fuar', 'Mobilya fuarı stant bedeli', 46_000))
  await entry(-60, 'Fuar katılım gideri', [{ accountCode: '760', debit: '46000', costCenterId: centers.STS! }, { accountCode: '770', credit: '46000' }])
  await entry(-1, 'Danışmanlık gideri tahakkuku, belge bekleniyor', [{ accountCode: '770', debit: '15000', costCenterId: centers.YNT! }, { accountCode: '381', credit: '15000' }], false)
}

/** Biten her ay için KDV mahsubu, hazırlığı ve beyanname kayıtları; son biten ay açık bırakılır */
export async function monthClose({ w }: Demo): Promise<void> {
  for (const { month, end } of w.time.finishedMonths(-118)) {
    if (end + 20 >= 0) continue
    await w.at(end + 20, '17:20')
    await w.run(accounting.RunRecurringEntries, { until: month }, 'muhasebe')
    const period = (await w.ask(accounting.ListFiscalYears, {})).flatMap((y) => y.periods).find((p) => p.startDate.startsWith(month))!
    await w.run(accounting.CreateVatOffset, { periodId: period.id }, 'muhasebe')
    const report = await w.ask(accounting.GetVatReturn, { id: period.id })
    await w.run(accounting.FinalizeVatReturn, { periodId: period.id, version: report.version }, 'muhasebe')
    // Son günü bir ay içinde olan beyannameler verilir; tutar kayıtlara göre önerilendir
    for (const due of (await w.ask(accounting.GetTaxCalendar, { days: 30 })).rows) {
      const { suggestion } = await w.ask(accounting.GetTaxFiling, { id: due.id })
      await w.run(accounting.FileTaxReturn, { id: due.id, version: due.version, filedOn: w.day(end + 20), reference: `${due.period}/${due.kind === 'vat1' ? '0015' : '0003'}`, ...(suggestion ? { amount: suggestion.amount } : {}) }, 'muhasebe')
    }
  }
}

/** Biten her ayın vergi, SGK ve icra borcu izleyen ayın 26'sına kadar bankadan ödenir */
export async function officialPayments({ w, company }: Demo): Promise<void> {
  for (const { month, start, end } of w.time.finishedMonths(-118)) {
    if (end + 25 >= 0) continue
    await w.at(end + 25, '11:30')
    const { rows } = await w.ask(accounting.GetTrialBalance, { from: w.day(start), to: w.day(end), level: 'main' })
    for (const [code, purpose, description] of [['360', 'tax', 'KDV, muhtasar ve damga vergisi'], ['361', 'social_security', 'SGK primi'], ['369', 'payroll_deduction', 'İcra dairesine kesinti']] as const) {
      const amount = rows.find((r) => r.code === code)?.credit
      if (!Number(amount)) continue
      const entry = await w.run(finance.CreateCashEntry, { type: 'out', date: w.day(end + 25), amount: amount!, description: `${description}, ${month}`, purpose, bankAccountId: company.bank }, 'finans')
      await w.act(finance.PostCashEntry, entry, {}, 'finans')
    }
  }
}
