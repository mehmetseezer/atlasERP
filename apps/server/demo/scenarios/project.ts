/** Projeler: sabit bedelli, hakedişli, saatlik, iç proje ve kapanmış proje. */
import * as project from '@atlas/addon-project/contracts'
import type { Demo } from '../demo.ts'
import { postInvoice } from '../trade.ts'

/** Hafta sonuna denk gelen günü bir önceki cumaya çeker. */
const weekday = (offset: number, day: (offset: number) => string): number => {
  const at = new Date(`${day(offset)}T00:00:00Z`).getUTCDay()
  return at === 0 ? offset - 2 : at === 6 ? offset - 1 : offset
}

const status = async ({ w }: Demo, code: string) => (await w.ask(project.ListTaskStatuses, {})).find((s) => s.code === code)!.id

async function open(d: Demo, input: Omit<project.ProjectInput, 'managerUserId' | 'privacy' | 'currencyCode'>, team: ReadonlyArray<readonly [user: string, role: string, bill: string, cost: string]>) {
  const { w } = d
  const created = await w.run(project.CreateProject, { currencyCode: 'TRY', privacy: 'company', managerUserId: w.user('proje'), ...input }, 'proje')
  for (const [user, role, billRate, costRate] of team) await w.run(project.CreateMember, { projectId: created.id, userId: w.user(user), role, billRate, costRate }, 'proje')
  await w.step(project.StartProject, project.GetProject, created.id, {}, 'proje')
  return created.id
}

type TaskPlan = readonly [name: string, assignee: string, start: number, end: number, hours: number, status: 'YAPILACAK' | 'SURUYOR' | 'KONTROL' | 'BITTI', priority?: 'high' | 'urgent']
/** Görevler sırayla birbirine bağlıdır: biri bitmeden sonraki başlamaz. */
async function plan(d: Demo, projectId: string, tasks: readonly TaskPlan[]) {
  const { w } = d
  const ids: string[] = []
  for (const [name, assignee, start, end, hours, code, priority] of tasks) {
    const task = await w.run(project.CreateTask, { name, projectId, statusId: await status(d, code), assigneeId: w.user(assignee), priority: priority ?? 'normal', plannedStart: w.day(start), plannedEnd: w.day(end), estimateHours: String(hours), billable: true }, 'proje')
    const before = ids.at(-1)
    if (before) await w.run(project.CreateTaskLink, { fromTaskId: before, toTaskId: task.id, lagDays: 0 }, 'proje')
    ids.push(task.id)
  }
  return ids
}

/** Zaman kaydı; `approve` verilmezse onay bekler */
async function hours({ w }: Demo, projectId: string, taskId: string | undefined, user: string, offset: number, amount: number, description: string, approve = true) {
  const entry = await w.run(project.CreateTimesheet, { projectId, ...(taskId ? { taskId } : {}), userId: w.user(user), workDate: w.day(weekday(offset, (o) => w.day(o))), hours: String(amount), billable: true, description }, 'proje')
  await w.act(project.SubmitTimesheet, entry, {}, 'proje')
  if (approve) await w.run(project.ApproveTimesheets, { ids: [entry.id] }, 'proje')
}

export async function projectSetup({ w }: Demo): Promise<void> {
  await w.at(-118, '10:00')
  await w.run(project.LoadDefaultTaskStatuses, {})
}

/** Sabit bedelli proje: kilometre taşları faturaya döner, bir görev gecikmiştir */
export async function officeProject(d: Demo): Promise<void> {
  const { w, partners, company } = d
  await w.at(-70)
  const id = await open(d, { code: 'PRJ-DELTA', name: 'Delta Gıda genel müdürlük yenileme', partnerId: partners.delta, billingType: 'fixed', startDate: w.day(-70), endDate: w.day(25), budgetHours: '260', budgetAmount: '520000', contractAmount: '850000', taxId: company.vat20, description: 'Üç katın yerleşim tasarımı, özel üretim mobilya ve montaj.' }, [['proje', 'Proje yöneticisi', '1800', '900'], ['uretim', 'Üretim sorumlusu', '1400', '700'], ['teknisyen', 'Montaj ustası', '950', '450']])
  const tasks = await plan(d, id, [
    ['Yerinde ölçü ve ihtiyaç listesi', 'proje', -70, -64, 24, 'BITTI'],
    ['Yerleşim planı ve onay', 'proje', -63, -50, 40, 'BITTI'],
    ['Birinci kat montajı', 'teknisyen', -48, -30, 60, 'BITTI'],
    ['İkinci kat montajı', 'teknisyen', -28, -5, 60, 'SURUYOR', 'high'],
    ['Üçüncü kat montajı', 'teknisyen', -4, 14, 60, 'YAPILACAK'],
    ['Kesin teslim ve eksik listesi', 'proje', 15, 25, 16, 'YAPILACAK'],
  ])
  const milestone = (name: string, due: number, amount: string, taskId: string) => w.run(project.CreateMilestone, { projectId: id, name, dueDate: w.day(due), amount, taskId }, 'proje')
  const design = await milestone('Tasarım onayı', -50, '170000', tasks[1]!)
  const first = await milestone('Birinci kat teslimi', -30, '255000', tasks[2]!)
  await milestone('İkinci kat teslimi', -5, '255000', tasks[3]!)
  await milestone('Kesin teslim', 25, '170000', tasks[5]!)
  for (const [task, user, offset, amount, text] of [[0, 'proje', -67, 7, 'Kat ölçüleri alındı'], [0, 'proje', -65, 6, 'İhtiyaç listesi'], [1, 'proje', -60, 8, 'Taslak plan'], [1, 'proje', -54, 7, 'Plan revizyonu']] as const) {
    await w.at(offset, '18:00')
    await hours(d, id, tasks[task], user, offset, amount, text)
  }
  await w.at(-50, '11:00')
  await w.step(project.ReachMilestone, project.GetMilestone, design.id, {}, 'proje')
  await w.step(project.InvoiceMilestone, project.GetMilestone, design.id, {}, 'proje')
  await postProjectInvoice(d, (await w.ask(project.GetMilestone, { id: design.id })).invoiceId)
  for (const [task, user, offset, amount, text] of [[2, 'teknisyen', -45, 8, 'Masa montajı'], [2, 'teknisyen', -41, 8, 'Dolap montajı'], [2, 'uretim', -38, 5, 'Ölçü düzeltmesi'], [2, 'teknisyen', -32, 7, 'Teslim hazırlığı']] as const) {
    await w.at(offset, '18:00')
    await hours(d, id, tasks[task], user, offset, amount, text)
  }
  await w.at(-29, '15:00')
  await w.step(project.ReachMilestone, project.GetMilestone, first.id, {}, 'proje')
  const cargo = await w.run(project.CreateExpense, { projectId: id, spentOn: w.day(-29), description: 'Vinç kiralama', documentNo: 'DEMO-VNC-12', amount: '14500', billable: false }, 'proje')
  await w.act(project.ApproveExpense, cargo, {}, 'proje')
  await w.at(-20, '18:00')
  await hours(d, id, tasks[3], 'teknisyen', -20, 8, 'İkinci kat söküm')
  await w.at(-2, '18:00')
  await hours(d, id, tasks[3], 'teknisyen', -2, 8, 'İkinci kat montaj', false)
}

async function postProjectInvoice(d: Demo, invoiceId: string | null) {
  if (!invoiceId) throw new Error('proje faturası açılmadı')
  await postInvoice(d, invoiceId)
}

/** Hakedişli proje: ilk hakediş faturalandı, ikincisi onaylı ve faturalanmayı bekler */
export async function progressProject(d: Demo): Promise<void> {
  const { w, partners, company } = d
  await w.at(-66)
  const id = await open(d, { code: 'PRJ-BILIM', name: 'Bilim Koleji kütüphane kurulumu', partnerId: partners.bilim, billingType: 'progress', startDate: w.day(-66), endDate: w.day(40), budgetHours: '180', budgetAmount: '390000', contractAmount: '620000', taxId: company.vat20 }, [['proje', 'Proje yöneticisi', '1800', '900'], ['teknisyen', 'Montaj ustası', '950', '450']])
  const tasks = await plan(d, id, [['Raf sistemi projesi', 'proje', -66, -52, 30, 'BITTI'], ['Raf üretimi', 'uretim', -51, -15, 80, 'KONTROL'], ['Kurulum', 'teknisyen', -10, 30, 60, 'YAPILACAK']])
  await w.at(-55, '18:00')
  await hours(d, id, tasks[0], 'proje', -55, 8, 'Raf çizimleri')
  await w.at(-36, '14:00')
  const first = await w.run(project.CreateProgressBill, { projectId: id, periodEnd: w.day(-36), progressPercent: '30', notes: 'Çizimler ve malzeme' }, 'proje')
  await w.act(project.ApproveProgressBill, first, {}, 'proje')
  await w.step(project.InvoiceProgressBill, project.GetProgressBill, first.id, {}, 'proje')
  await postProjectInvoice(d, (await w.ask(project.GetProgressBill, { id: first.id })).invoiceId)
  await w.at(-6, '14:00')
  const second = await w.run(project.CreateProgressBill, { projectId: id, periodEnd: w.day(-6), progressPercent: '55', notes: 'Raf üretimi' }, 'proje')
  await w.act(project.ApproveProgressBill, second, {}, 'proje')
}

/** Saatlik proje: onaylı zaman faturalandı, yenisi birikiyor, masraf müşteriye yansır */
export async function hourlyProject(d: Demo): Promise<void> {
  const { w, partners, company } = d
  await w.at(-49)
  const id = await open(d, { code: 'PRJ-MARMARA', name: 'Marmara Lojistik ergonomi danışmanlığı', partnerId: partners.marmara, billingType: 'time_material', startDate: w.day(-49), endDate: w.day(30), budgetHours: '60', hourlyRate: '1800', taxId: company.vat20 }, [['proje', 'Danışman', '1800', '900']])
  const [survey, report] = await plan(d, id, [['Çalışan görüşmeleri', 'proje', -49, -30, 24, 'BITTI'], ['Rapor ve öneri', 'proje', -28, 10, 30, 'SURUYOR']])
  for (const offset of [-46, -43, -39, -35]) {
    await w.at(offset, '18:10')
    await hours(d, id, survey, 'proje', offset, 5, 'Görüşme ve ölçüm')
  }
  const travel = await w.run(project.CreateExpense, { projectId: id, spentOn: w.day(-35), description: 'Şehir dışı yol gideri', documentNo: 'DEMO-YOL-3', amount: '2400', billable: true, markup: '10' }, 'proje')
  await w.act(project.ApproveExpense, travel, {}, 'proje')
  await w.at(-31, '10:00')
  const { invoiceId } = await w.run(project.InvoiceTimesheets, { projectId: id, invoiceDate: w.day(-31), expenseIds: [travel.id] }, 'proje')
  await postProjectInvoice(d, invoiceId)
  for (const offset of [-17, -12, -7]) {
    await w.at(offset, '18:10')
    await hours(d, id, report, 'proje', offset, 6, 'Rapor yazımı')
  }
}

/** Şirket içi ve kapanmış projeler */
export async function otherProjects(d: Demo): Promise<void> {
  const { w, partners, company } = d
  await w.at(-115)
  const done = await open(d, { code: 'PRJ-EGE', name: 'Ege Yazılım toplantı odaları', partnerId: partners.ege, billingType: 'fixed', startDate: w.day(-115), endDate: w.day(-80), budgetHours: '40', contractAmount: '180000', taxId: company.vat20 }, [['proje', 'Proje yöneticisi', '1800', '900']])
  const [only] = await plan(d, done, [['Tasarım ve kurulum', 'proje', -115, -80, 40, 'BITTI']])
  const delivery = await w.run(project.CreateMilestone, { projectId: done, name: 'Teslim', dueDate: w.day(-80), amount: '180000' }, 'proje')
  await w.at(-95, '18:00')
  await hours(d, done, only, 'proje', -95, 8, 'Kurulum')
  await w.at(-80, '12:00')
  await w.step(project.ReachMilestone, project.GetMilestone, delivery.id, {}, 'proje')
  await w.step(project.InvoiceMilestone, project.GetMilestone, delivery.id, {}, 'proje')
  await postProjectInvoice(d, (await w.ask(project.GetMilestone, { id: delivery.id })).invoiceId)
  await w.at(-74)
  await w.step(project.CloseProject, project.GetProject, done, {}, 'proje')
  await w.at(-33)
  const inside = await open(d, { code: 'PRJ-IC-01', name: 'İkinci mağaza hazırlığı', billingType: 'internal', startDate: w.day(-33), endDate: w.day(60), budgetHours: '120' }, [['proje', 'Yürüten', '0', '900'], ['yonetici', 'Karar veren', '0', '1500'], ['magaza', 'Mağaza', '0', '600']])
  await plan(d, inside, [['Yer araştırması', 'magaza', -33, -10, 30, 'SURUYOR'], ['Kira görüşmesi', 'yonetici', -9, 15, 12, 'YAPILACAK', 'urgent']])
  await w.at(-9)
  await w.step(project.HoldProject, project.GetProject, inside, {}, 'proje')
}
