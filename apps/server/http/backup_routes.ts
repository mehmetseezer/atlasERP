/**
 * Sistem yönetimi · Yedekleme (ADR-0055): otomatik yedeğin günü, saati ve saklama sayısı, son yedekler, elle yedek.
 * Yedek bütün şirketleri kapsar; izni hazır rollerde yoktur, sistem yöneticisi verir.
 */
import router from '@adonisjs/core/services/router'
import type { HttpContext } from '@adonisjs/core/http'
import { AuthenticationError, AuthorizationError, ValidationError, __, translated, numberLocale } from '@atlas/kernel'
import { SecurityTokens } from '@atlas/core-security'
import { ServicesTokens, type BackupSchedule } from '@atlas/core-services'
import { atlasApplication } from './atlas_state.ts'
import { BACKUP_PERMISSION, BACKUP_ROUTE } from './shell.ts'

const DAYS = translated(['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'])

const size = (bytes: number) => {
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value.toLocaleString(numberLocale(), { maximumFractionDigits: 1 })} ${units[unit]}`
}

export function registerBackupRoutes(): void {
  const { container } = atlasApplication()
  const backups = () => container.resolve(ServicesTokens.Backups)

  const authorize = async (ctx: HttpContext) => {
    const { principal, companyId } = ctx.atlas
    if (!principal) throw new AuthenticationError(__('Oturum açmanız gerekiyor.'))
    if (!(await container.resolve(SecurityTokens.IdentityBridge).can(principal, BACKUP_PERMISSION, companyId)))
      throw new AuthorizationError(__('Yedekleme ayarlarını yönetme yetkiniz yok.'))
  }

  const page = async (ctx: HttpContext, extra: { form?: BackupSchedule; errors?: Record<string, string> } = {}) => {
    const service = backups()
    const [schedule, list, health, nextRun, job] = await Promise.all([service.schedule(), service.list(), service.health(), service.nextRun(), service.lastJob()])
    const failed = job?.error && !(list[0] && list[0].createdAt > job.createdAt) ? job.error : null
    return ctx.view.render('pages/system/backups', {
      form: extra.form ?? schedule,
      errors: extra.errors ?? {},
      days: DAYS.map((label, i) => ({ label, value: (i + 1) % 7 })),
      backups: list.map((b) => ({ ...b, size: size(b.bytes), missing: b.missing.length })),
      directory: service.directory,
      nextRun,
      late: health.details.late === true,
      failed,
      running: !!job?.running,
      notice: { saved: __('Yedekleme ayarları kaydedildi.'), started: __('Yedek alınıyor; bitince listede görünür.') }[String(ctx.request.qs().done)] ?? '',
    })
  }

  router
    .get(BACKUP_ROUTE, async (ctx) => {
      await authorize(ctx)
      return page(ctx)
    })
    .as('system.backups')

  router
    .post(BACKUP_ROUTE, async (ctx) => {
      await authorize(ctx)
      const form: BackupSchedule = {
        enabled: ctx.request.input('enabled') === 'on',
        days: [ctx.request.input('days') ?? []].flat().map(Number),
        time: String(ctx.request.input('time') ?? ''),
        keep: Number(ctx.request.input('keep') || NaN),
      }
      try {
        await backups().configure(form)
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error
        ctx.response.status(422)
        return page(ctx, { form, errors: Object.fromEntries(error.issues.map((i) => [i.path, i.message])) })
      }
      return ctx.response.redirect().status(303).toPath(`${BACKUP_ROUTE}?done=saved`)
    })
    .as('system.backups.save')

  router
    .post(`${BACKUP_ROUTE}/run`, async (ctx) => {
      await authorize(ctx)
      await backups().requestManual()
      return ctx.response.redirect().status(303).toPath(`${BACKUP_ROUTE}?done=started`)
    })
    .as('system.backups.run')
}
