/** Muhasebe: masraf merkezleri, dönemsellik kaydı, KDV mahsubu ve beyannamesi, dönem kilidi. */
import * as accounting from '@atlas/addon-accounting/contracts'
import type { Demo } from '../demo.ts'

export async function accountingSetup({ w }: Demo): Promise<void> {
  await w.at(-121, '13:00')
  const centers: Record<string, string> = {}
  for (const [code, name, type] of [['URT', 'Üretim', 'production'], ['STS', 'Satış ve mağaza', 'sales'], ['YNT', 'Yönetim', 'admin'], ['SRV', 'Montaj ve servis', 'service']] as const) centers[code] = (await w.run(accounting.CreateCostCenter, { code, name, type, isActive: true }, 'muhasebe')).id
  const month = (offset: number) => w.day(offset).slice(0, 7)
  await w.run(accounting.CreateRecurringEntry, { name: 'Yangın ve hırsızlık sigortası', kind: 'expense', accountFrom: '180', accountTo: '770', costCenterId: centers.YNT!, total: '84000', startMonth: month(-121), months: 12 }, 'muhasebe')

  const entry = async (offset: number, description: string, lines: accounting.JournalEntryInput['lines'], post = true) => {
    await w.at(offset, '16:00')
    const draft = await w.run(accounting.CreateJournalEntry, { type: 'general', date: w.day(offset), description, lines }, 'muhasebe')
    if (post) await w.act(accounting.PostJournalEntry, draft, {}, 'muhasebe')
  }
  await entry(-118, 'Yıllık sigorta poliçesi ödemesi', [{ accountCode: '180', debit: '84000' }, { accountCode: '102', credit: '84000' }])
  await entry(-60, 'Fuar katılım gideri', [{ accountCode: '760', debit: '46000', costCenterId: centers.STS! }, { accountCode: '102', credit: '46000' }])
  await entry(-27, 'Ofis temizlik malzemesi', [{ accountCode: '770', debit: '3200', costCenterId: centers.YNT! }, { accountCode: '102', credit: '3200' }])
  await entry(-1, 'Danışmanlık gideri tahakkuku, belge bekleniyor', [{ accountCode: '770', debit: '15000', costCenterId: centers.YNT! }, { accountCode: '381', credit: '15000' }], false)
}

/** Biten her ay için KDV mahsubu, beyanname ve dönem kilidi; son biten ay açık bırakılır */
export async function monthClose({ w }: Demo): Promise<void> {
  for (const { month, end } of w.time.finishedMonths(-118)) {
    if (end + 20 >= 0) continue
    await w.at(end + 20, '17:20')
    await w.run(accounting.RunRecurringEntries, { until: month }, 'muhasebe')
    const period = (await w.ask(accounting.ListFiscalYears, {})).flatMap((y) => y.periods).find((p) => p.startDate.startsWith(month))!
    await w.run(accounting.CreateVatOffset, { periodId: period.id }, 'muhasebe')
    const report = await w.ask(accounting.GetVatReturn, { id: period.id })
    await w.run(accounting.FinalizeVatReturn, { periodId: period.id, version: report.version }, 'muhasebe')
  }
}
