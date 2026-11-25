import type { HttpContext } from '@adonisjs/core/http'
import audit from '../../../app/core/audit/audit_service.ts'
import currencyService from '../services/currency_service.ts'
import type { AddonManager } from '../../../app/core/addons/manager.ts'
import type { ScheduleDefinition } from '../../../app/core/addons/types.ts'

export default class SettingsController {
  /**
   * ⚙️ Merkezi Ayarlar Hub'ı
   * Tamamen AddonManager üzerinden dinamik olarak beslenir.
   */
  async index({ view }: HttpContext) {
    return view.render('base::settings_hub')
  }

  /**
   * Genel Sistem ve Şirket Ayarları
   */
  async general({ view }: HttpContext) {
    await currencyService.ensureSeed()
    const baseCurrency = await currencyService.getBaseCurrency()
    const currencies = await currencyService.getActiveCurrencies()

    const config = {
      companyName: 'Atlas Teknoloji A.Ş.',
      currency: baseCurrency.code,
      currencySymbol: baseCurrency.symbol,
      defaultVat: 20,
      country: 'Türkiye',
      timezone: 'Europe/Istanbul',
    }

    return view.render('base::general_settings', { config, currencies, baseCurrency })
  }

  /**
   * Genel ayarları güncelle + Otomatik Audit Log
   */
  async updateGeneral({ request, response, session }: HttpContext) {
    const baseCurrency = await currencyService.getBaseCurrency()
    const companyName = request.input('company_name', 'Atlas Teknoloji A.Ş.').trim()
    const currency = request.input('currency', baseCurrency.code)
    const defaultVat = request.input('default_vat', '20')

    await currencyService.setBaseCurrency(currency)

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'base',
      action: 'Ayar Değişikliği',
      summary: 'Genel Şirket ve Sistem Parametreleri güncellendi.',
      details: `Firma: ${companyName}, Para Birimi: ${currency}, KDV: %${defaultVat}`,
      entityType: 'settings',
    })

    session.flash('success', `${companyName} sistem ayarları başarıyla kaydedildi.`)
    return response.redirect('/settings')
  }

  /**
   * 🛡️ Yetki ve Rol Matrisi Ekranı
   * AddonManager.permissions üzerinden tüm aktif modüllerin yetki tanımlarını sunar.
   */
  async permissions({ view }: HttpContext) {
    const { default: app } = await import('@adonisjs/core/services/app')
    const addonManager = (await app.container.make('addon.manager')) as any

    const groupedPermissions = addonManager.permissions.getGrouped()
    const allPermissions = addonManager.permissions.getAll()

    return view.render('base::permissions', {
      groupedPermissions,
      allPermissions,
      totalCount: allPermissions.length,
      categoryCount: Object.keys(groupedPermissions).length,
    })
  }

  /**
   * ⏱️ Zamanlanmış Arka Plan ve Cron Görevleri Paneli
   */
  async schedules({ view }: HttpContext) {
    const { default: app } = await import('@adonisjs/core/services/app')
    const addonManager = (await app.container.make('addon.manager')) as AddonManager

    const allSchedules = addonManager.schedules.getAll()

    return view.render('base::schedules', {
      allSchedules,
      totalCount: allSchedules.length,
      activeCount: allSchedules.filter((s: ScheduleDefinition) => s.enabled).length,
    })
  }

  /**
   * ⚡ Zamanlanmış Bir Görevi Manuel Tetikle
   */
  async runSchedule({ params, response, session }: HttpContext) {
    const { key } = params
    const { default: app } = await import('@adonisjs/core/services/app')
    const addonManager = (await app.container.make('addon.manager')) as AddonManager

    const schedule = addonManager.schedules.get(key)
    if (!schedule) {
      session.flash('error', `Görev bulunamadı: ${key}`)
      return response.redirect('/settings/schedules')
    }

    // Kayıtlı görev işleyicisini çalıştır
    const execResult = await addonManager.schedules.execute(key)
    if (execResult.hasHandler) {
      if (execResult.executed) {
        const detail =
          typeof execResult.result === 'number' ? ` (${execResult.result} kayıt güncellendi)` : ''
        session.flash('success', `"${schedule.name}" görevi başarıyla tamamlandı${detail}.`)
      } else {
        session.flash(
          'warning',
          `"${schedule.name}" görevi çalışırken uyarı oluştu: ${execResult.error}`
        )
      }
    } else {
      session.flash('info', `"${schedule.name}" için kayıtlı bir işleyici henüz tanımlanmamış.`)
    }

    await audit.log({
      module: schedule.addonSlug || 'base',
      action: 'Zamanlanmış Görev Çalıştırıldı',
      summary: `"${schedule.name}" arka plan görevi yönetici tarafından manuel çalıştırıldı.`,
      details: `Cron: ${schedule.cronExpression || `${schedule.intervalMinutes} dk`}`,
      entityType: 'schedule',
    })

    return response.redirect('/settings/schedules')
  }
}
