import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import currencyService from '../services/currency_service.ts'
import Currency from '../models/currency.ts'
import CurrencyRate from '../models/currency_rate.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export default class CurrencyController {
  /**
   * 🏛️ Para Birimleri ve Döviz Kurları Yönetim Ekranı
   */
  async index({ view }: HttpContext) {
    await currencyService.ensureSeed()

    const currencies = await currencyService.getAllCurrencies()
    const baseCurrency = await currencyService.getBaseCurrency()

    // En son TCMB güncelleme tarihini bul
    const latestRate = await CurrencyRate.query().orderBy('date', 'desc').first()
    const lastUpdateDate = latestRate ? latestRate.date : 'Bugün'

    // Hızlı özet kartları için temel dövizleri bul
    const usd = currencies.find((c) => c.code === 'USD')
    const eur = currencies.find((c) => c.code === 'EUR')
    const gbp = currencies.find((c) => c.code === 'GBP')
    const chf = currencies.find((c) => c.code === 'CHF')

    return view.render('base::currencies', {
      currencies,
      baseCurrency,
      lastUpdateDate,
      ratesSummary: { usd, eur, gbp, chf },
    })
  }

  /**
   * 🔄 TCMB Resmi Kurlarını Manuel / Buton ile Güncelle
   */
  async syncTcmb({ response, session }: HttpContext) {
    const result = await currencyService.fetchTcmbRates()

    if (result.success) {
      await audit.log({
        module: 'base',
        action: 'TCMB Kur Güncellemesi',
        summary: 'TCMB üzerinden döviz kurları başarıyla güncellendi.',
        details: `${result.count} adet para birimi kuru TCMB verileriyle güncellendi. Tarih: ${result.date}`,
        entityType: 'currency',
      })

      session.flash(
        'success',
        `TCMB döviz kurları başarıyla güncellendi (${result.count} döviz kuru senkronize edildi).`
      )
    } else {
      session.flash(
        'warning',
        `TCMB kurları çekilemedi: ${result.error}. Yerel sistem kurları kullanılmaya devam ediyor.`
      )
    }

    return response.redirect('/settings/currencies')
  }

  /**
   * ➕ Yeni Para Birimi Ekle
   */
  /**
   * ➕ Yeni Para Birimi Tanımla (Odoo res.currency standardı)
   */
  async store({ request, response, session }: HttpContext) {
    const code = request.input('code', '').trim().toUpperCase()
    const name = request.input('name', '').trim()
    const symbol = request.input('symbol', '').trim() || code
    const rate = Number(request.input('rate', 1.0)) || 1.0
    const rounding = Number(request.input('rounding', 0.01)) || 0.01
    const decimalPlaces = Number(request.input('decimal_places', 2)) || 2
    const position = request.input('position') === 'before' ? 'before' : 'after'
    const isActive = request.input('is_active') === 'on' || request.input('is_active') === 'true'

    if (!code || !name) {
      session.flash('error', 'Para birimi kodu ve adı zorunludur.')
      return response.redirect('/settings/currencies')
    }

    const existing = await Currency.query().where('code', code).first()
    if (existing) {
      session.flash('error', `${code} para birimi zaten sistemde tanımlı.`)
      return response.redirect('/settings/currencies')
    }

    const inverseRate = rate > 0 ? 1 / rate : 1.0

    const currency = await Currency.create({
      code,
      name,
      symbol,
      rate,
      inverseRate,
      rounding,
      decimalPlaces,
      position,
      isActive,
      isBase: false,
    })

    await audit.log({
      module: 'base',
      action: 'Yeni Para Birimi',
      summary: `${currency.code} (${currency.name}) para birimi eklendi.`,
      details: `Kod: ${code}, Sembol: ${symbol}, Kur: ${rate}, Konum: ${position}`,
      entityType: 'currency',
      entityId: currency.id,
    })

    session.flash('success', `${code} para birimi başarıyla kaydedildi.`)
    return response.redirect('/settings/currencies')
  }

  /**
   * ✏️ Para Birimi Kur / Bilgi Güncelleme (Odoo Standardı)
   */
  async update({ params, request, response, session }: HttpContext) {
    const currency = await Currency.findOrFail(params.id)
    const rate = Number(request.input('rate'))
    const symbol = request.input('symbol', currency.symbol).trim()
    const decimalPlaces = Number(request.input('decimal_places', currency.decimalPlaces || 2))
    const position = request.input('position') === 'before' ? 'before' : 'after'
    const isActive = request.input('is_active') === 'on' || request.input('is_active') === 'true'

    if (!Number.isNaN(rate) && rate > 0 && !currency.isBase) {
      currency.rate = rate
      currency.inverseRate = 1 / rate
    }
    currency.symbol = symbol
    currency.decimalPlaces = decimalPlaces
    currency.position = position
    currency.isActive = isActive
    await currency.save()

    await audit.log({
      module: 'base',
      action: 'Para Birimi Güncelleme',
      summary: `${currency.code} parametreleri güncellendi.`,
      details: `Kur: ${currency.rate}, Sembol: ${currency.symbol}, Konum: ${currency.position}, Basamak: ${currency.decimalPlaces}`,
      entityType: 'currency',
      entityId: currency.id,
    })

    session.flash('success', `${currency.code} para birimi güncellendi.`)
    return response.redirect('/settings/currencies')
  }

  /**
   * ✍️ Manuel Tarihli Kur Ekleme / Güncelleme (Odoo res.currency.rate standardı)
   */
  async addRate({ params, request, response, session }: HttpContext) {
    const currency = await Currency.findOrFail(params.id)
    const date = request.input('date', DateTime.now().toFormat('yyyy-MM-dd'))
    const rate = Number(request.input('rate'))
    const forexBuying = request.input('forex_buying')
      ? Number(request.input('forex_buying'))
      : undefined
    const forexSelling = request.input('forex_selling')
      ? Number(request.input('forex_selling'))
      : undefined

    if (Number.isNaN(rate) || rate <= 0) {
      session.flash('error', 'Geçerli bir kur değeri girmelisiniz.')
      return response.redirect('/settings/currencies')
    }

    await currencyService.addOrUpdateRate(currency.id, {
      date,
      rate,
      forexBuying: forexBuying ?? rate,
      forexSelling: forexSelling ?? rate,
      source: 'MANUAL',
    })

    session.flash('success', `${currency.code} için ${date} tarihli manuel kur kaydedildi.`)
    return response.redirect('/settings/currencies')
  }

  /**
   * 🗑️ Manuel Kur Kaydını Sil
   */
  async deleteRate({ params, response, session }: HttpContext) {
    await currencyService.deleteRate(params.id)
    session.flash('success', 'Kur kaydı başarıyla silindi.')
    return response.redirect('/settings/currencies')
  }

  /**
   * 🔍 Tarihe Göre Kur Sorgulama JSON API (Modüller için: Satış, Satın Alma, Fatura)
   * GET /api/currencies/rate-at-date?code=USD&date=2026-09-02
   */
  async getRateAtDateApi({ request, response }: HttpContext) {
    const code = request.input('code', 'USD').toUpperCase()
    const date = request.input('date')
    const result = await currencyService.getRateAtDate(code, date)
    if (!result) {
      return response.status(404).json({ error: 'Para birimi bulunamadı' })
    }
    return response.json(result)
  }

  /**
   * 🌟 Baz Para Birimini Değiştir
   */
  async setBase({ params, response, session }: HttpContext) {
    const currency = await Currency.findOrFail(params.id)
    await currencyService.setBaseCurrency(currency.code)

    await audit.log({
      module: 'base',
      action: 'Baz Para Birimi Değişimi',
      summary: `Şirket ana para birimi ${currency.code} (${currency.symbol}) olarak belirlendi.`,
      details: `Tüm sistem kurları ${currency.code} baz alınarak yeniden oranlandı.`,
      entityType: 'currency',
      entityId: currency.id,
    })

    session.flash(
      'success',
      `Şirket varsayılan ana para birimi ${currency.code} olarak güncellendi.`
    )
    return response.redirect('/settings/currencies')
  }

  /**
   * 📈 Kur Geçmişi JSON API
   */
  async history({ params, response }: HttpContext) {
    const currency = await Currency.findOrFail(params.id)
    const rates = await CurrencyRate.query()
      .where('currencyId', currency.id)
      .orderBy('date', 'desc')
      .limit(30)

    return response.json({
      currency,
      rates,
    })
  }

  /**
   * 💱 Anlık Çevrim JSON API (AJAX için)
   * GET /api/currencies/convert?amount=100&from=USD&to=TRY
   */
  async convertApi({ request, response }: HttpContext) {
    const amount = Number(request.input('amount', 1))
    const from = String(request.input('from', 'TRY')).toUpperCase()
    const to = String(request.input('to', 'TRY')).toUpperCase()

    const result = await currencyService.convert(amount, from, to)
    return response.json(result)
  }

  /**
   * 🏷️ Aktif Kurlar JSON API
   */
  async listApi({ response }: HttpContext) {
    const currencies = await currencyService.getActiveCurrencies()
    const base = await currencyService.getBaseCurrency()
    return response.json({ base, currencies })
  }
}
