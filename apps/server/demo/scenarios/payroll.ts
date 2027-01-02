/** Bordro: biten her ay hesaplanır, onaylanır, muhasebeye gider ve ödenir; içinde bulunulan ay hazırlanır. */
import * as finance from '@atlas/addon-finance/contracts'
import * as payroll from '@atlas/addon-payroll/contracts'
import type { Demo } from '../demo.ts'
import { employees, PEOPLE } from './hr.ts'

/** Bordronun başladığı ay: demonun ilk tam ayı */
const months = ({ w }: Demo) => w.time.finishedMonths(-120).filter((m) => m.start >= -122)

export async function payrollSetup(d: Demo): Promise<void> {
  const { w } = d
  await w.at(-119, '09:30')
  await w.run(payroll.LoadParameterPack, {})
  await extendParameters(d)
  await w.run(payroll.LoadDefaultItems, {})
  const of = await employees(d)
  const first = months(d)[0]!
  const elapsed = Number(first.month.slice(5)) - 1
  for (const p of PEOPLE)
    await w.run(payroll.CreateContract, {
      employeeId: of(p.key), validFrom: w.day(first.start), wagePeriod: 'monthly', wageType: 'gross', sgkStatus: 'normal',
      ...(p.wage ? { isMinimumWage: false, amount: String(p.wage) } : { isMinimumWage: true }),
      // Yılın önceki aylarında kesilen verginin matrahı; vergi dilimi buradan devam eder
      ...(elapsed && p.wage ? { openingTaxBase: (p.wage * 0.85 * elapsed).toFixed(2) } : {}),
    }, 'ik')
  await w.run(payroll.CreateAdvance, { employeeId: of('surucu'), paidOn: w.day(Math.max(-119, first.start)), amount: '15000', installments: 3, notes: 'Taşınma avansı' }, 'ik')
  // Avans finansta ödeme talebidir; ödenince 196'ya yazılır, bordro kesintisi kapatır
  const advances = (await w.ask(finance.ListPaymentRequests, { status: 'open' })).filter((r) => r.sourceType === 'payroll.advance')
  await w.run(finance.PayPaymentRequests, { ids: advances.map((r) => r.id), bankAccountId: d.company.bank }, 'finans')
  // Her ay yinelenen kalemler bir kez girilir, bordro kendiliğinden ekler
  const items = new Map((await w.ask(payroll.ListItems, {})).map((i) => [i.code, i.id]))
  const everyone = PEOPLE.map((p) => of(p.key))
  await w.run(payroll.AddRecurringItems, { employeeIds: everyone, itemId: items.get('YOL')!, amount: '2400', basis: 'days', fromMonth: first.month, note: 'Yol yardımı' }, 'ik')
  await w.run(payroll.AddRecurringItems, { employeeIds: [of('teknisyen'), of('surucu')], itemId: items.get('SENDIKA')!, amount: '450', basis: 'fixed', fromMonth: first.month }, 'ik')
  const settings = await w.ask(payroll.GetPayrollSettings, {})
  await w.run(payroll.UpdatePayrollSettings, { dayBasis: settings.dayBasis, paySickDays: settings.paySickDays, monthlyHours: settings.monthlyHours, paymentDay: 5, pensionProvider: 'Örnek Emeklilik A.Ş.', version: settings.version })
  await w.run(payroll.CreateGarnishment, { employeeId: of('teknisyen'), kind: 'execution', fileNo: 'DEMO-2417', office: 'Örnek İcra Dairesi', receivedOn: w.day(-119), total: '42000', priority: 1, isActive: true }, 'ik')
}

/** Hazır pakette yeni yılın değeri henüz yoksa eskisi sürdürülür; kaynağında gerçek değer olmadığı yazar. */
async function extendParameters({ w }: Demo): Promise<void> {
  const latest = new Map<string, payroll.ParameterDto>()
  for (const p of await w.ask(payroll.ListParameters, {})) if (p.validFrom > (latest.get(p.name)?.validFrom ?? '')) latest.set(p.name, p)
  for (const p of latest.values()) {
    if (!p.validTo || p.validTo >= w.day(31)) continue
    await w.run(payroll.CreateParameter, { name: p.name!, value: p.value, validFrom: w.day(w.time.offset(p.validTo) + 1), source: 'Demo varsayımı: önceki değer sürdürüldü, resmî değer değildir' })
  }
}

export async function payrollMonths(d: Demo): Promise<void> {
  const { w, company } = d
  await w.at(-118, '09:00')
  const of = await employees(d)
  const items = new Map((await w.ask(payroll.ListItems, {})).map((i) => [i.code, i.id]))
  const prepare = async (month: string) => {
    // Ayrılanın kıdem ve izin hesabı aynı ayın bordrosundan önce kesinleşir
    for (const t of await w.ask(payroll.ListTerminations, {})) if (t.status === 'draft') await w.act(payroll.ApproveTermination, t, {}, 'ik')
    const period = await w.run(payroll.CreatePeriod, { month }, 'ik')
    await w.run(payroll.FillTimesheets, { periodId: period.id }, 'ik')
    await w.run(payroll.CreateAdjustment, { periodId: period.id, employeeId: of('temsilci'), itemId: items.get('PRIM')!, amount: '9500', note: 'Satış primi' }, 'ik')
    await w.step(payroll.CalculatePeriod, payroll.GetPeriod, period.id, {}, 'ik')
    return period.id
  }
  for (const { month, end } of months(d)) {
    await w.at(end + 1, '08:30')
    const id = await prepare(month)
    await w.step(payroll.ApprovePeriod, payroll.GetPeriod, id, {}, 'yonetici')
    await w.step(payroll.PostPeriod, payroll.GetPeriod, id, {}, 'ik')
    if (end + 5 > 0) continue
    await w.at(end + 5, '10:15')
    const due = (await w.ask(finance.ListPaymentRequests, { status: 'open' })).filter((r) => r.sourceType.startsWith('payroll'))
    if (due.length) await w.run(finance.PayPaymentRequests, { ids: due.map((r) => r.id), bankAccountId: company.bank }, 'finans')
    const posted = await w.ask(payroll.GetPeriod, { id })
    await w.run(payroll.SendSlips, { periodId: id, version: posted.version, email: true }, 'ik')
  }
  await w.at(0, '08:10')
  await prepare(w.day().slice(0, 7))
}

/** Kıdem karşılığı ve geriye dönük zam: son biten ay için */
export async function payrollYearEnd(d: Demo): Promise<void> {
  const { w } = d
  const last = months(d).at(-1)!
  await w.at(Math.min(last.end + 6, 0), last.end + 6 < 0 ? '16:00' : '08:25')
  const provision = await w.run(payroll.CreateSeveranceProvision, { month: last.month, leaverRate: '5', notes: 'Ay sonu karşılığı' }, 'ik')
  await w.act(payroll.PostSeveranceProvision, provision, {}, 'yonetici')
  await w.run(payroll.CreateRetroRun, { fromMonth: last.month, percent: '6', reason: 'Performans zammı geçen aydan geçerli' }, 'ik')
}
