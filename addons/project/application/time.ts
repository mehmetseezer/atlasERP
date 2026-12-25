/** Zaman kaydı kuralları (Modül Kitapçığı project, kural 1): açık proje, ekip, kayıt birimi ve günlük sınır. */
import { ValidationError } from '@atlas/kernel'
import { fitsUnit, hours, hoursText, isDate, sumHours } from '../domain/time.ts'
import { ProjectMachine } from '../contracts/index.ts'
import { worksOn } from './access.ts'
import type { ProjectAppTables, ProjectRow, TimesheetRow } from './rows.ts'
import { loadSettings } from './settings.ts'

export const isClosed = (project: Pick<ProjectRow, 'status'>) => project.status === 'done' || project.status === 'cancelled'
const labelOf = (project: ProjectRow) => ProjectMachine.states.find((s) => s.id === project.status)?.label ?? project.status

export interface Issue {
  readonly path: string
  readonly message: string
}
export type TimePlan = Pick<TimesheetRow, 'project_id' | 'task_id' | 'user_id' | 'work_date' | 'hours' | 'billable'>

export const closedIssue = (project: ProjectRow): Issue => ({ path: 'projectId', message: `proje kapalı (${labelOf(project)}); zaman girilemez` })

/** Tek kaydın kuralları. `billable`: iç projede ve faturalanmayan görevde kapanır. */
export async function checkTime(t: ProjectAppTables, plan: TimePlan): Promise<{ readonly issues: Issue[]; readonly billable: number }> {
  const issues: Issue[] = []
  if (!isDate(plan.work_date)) issues.push({ path: 'workDate', message: 'geçerli bir tarih değil' })
  const { timeUnit } = await loadSettings(t.settings)
  const spent = hours(plan.hours)
  if (spent.isNegative() || spent.isZero()) issues.push({ path: 'hours', message: 'sıfırdan büyük olmalı' })
  else if (!fitsUnit(spent, Number(timeUnit))) issues.push({ path: 'hours', message: `${timeUnit} dakikanın katı olmalı` })
  const project = await t.projects.findOne({ id: plan.project_id })
  if (!project) return { issues: [...issues, { path: 'projectId', message: 'kayıt bulunamadı' }], billable: 0 }
  if (isClosed(project)) issues.push(closedIssue(project))
  else if (!(await worksOn(t, project, plan.user_id))) issues.push({ path: 'projectId', message: 'kişi bu projenin ekibinde değil' })
  const task = plan.task_id ? await t.tasks.findOne({ id: plan.task_id }) : undefined
  if (plan.task_id && task?.project_id !== project.id) issues.push({ path: 'taskId', message: 'görev bu projede değil' })
  return { issues, billable: plan.billable && project.billing_type !== 'internal' && task?.billable !== 0 ? 1 : 0 }
}

export async function assertTime(t: ProjectAppTables, plan: TimePlan): Promise<{ readonly billable: number }> {
  const { issues, billable } = await checkTime(t, plan)
  if (issues.length) throw new ValidationError('Geçersiz girdi', issues)
  return { billable }
}

/** Kayıt yazıldıktan sonra çağrılır; kişinin o günkü bütün projelerdeki toplamı sınırı aşarsa işlem geri alınır. */
export async function assertDay(t: ProjectAppTables, userId: string, date: string, path = 'hours'): Promise<void> {
  const { dailyLimit } = await loadSettings(t.settings)
  const total = sumHours((await t.timesheets.find({ user_id: userId, work_date: date })).map((r) => r.hours))
  if (total.compare(hours(dailyLimit)) > 0)
    throw new ValidationError('Geçersiz girdi', [{ path, message: `günlük toplam ${hoursText(total)} saat oluyor; sınır ${hoursText(hours(dailyLimit))} saat` }])
}
