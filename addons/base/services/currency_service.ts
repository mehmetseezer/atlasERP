import { DateTime } from 'luxon'
import Currency from '../models/currency.ts'
import CurrencyRate from '../models/currency_rate.ts'
import { DEFAULT_CURRENCIES, CURRENCY_SYMBOLS } from '../constants.ts'

export interface TcmbParsedRate {
  code: string
  name: string
  forexBuying: number
  forexSelling: number
  banknoteBuying: number | null
  banknoteSelling: number | null
  crossRateUSD: number | null
  crossRateOther: number | null
}

export class CurrencyService {
  /**
   * ⚡ Para birimi tablosunu garantiye al ve başlangıç verilerini yükle
   */
  async ensureSeed(): Promise<void> {
    const count = await Currency.query().count('* as total')
    const total = Number(count[0]?.$extras?.total || 0)

    if (total === 0) {
      for (const curr of DEFAULT_CURRENCIES) {
        const rate = curr.rate || 1.0
        await Currency.create({
          code: curr.code,
          name: curr.name,
          symbol: curr.symbol,
          rate: rate,
          inverseRate: rate > 0 ? 1 / rate : 1.0,
          rounding: 0.01,
          decimalPlaces: 2,
          position: curr.code === 'USD' || curr.code === 'GBP' ? 'before' : 'after',
          isBase: curr.isBase,
          isActive: curr.isActive,
        })
      }
    }
  }

  /**
   * 🌐 TCMB Resmi XML Servisinden Güncel Kurları Çek ve Veritabanına İşle
   * Endpoint: https://www.tcmb.gov.tr/kurlar/today.xml
   */
  async fetchTcmbRates(): Promise<{
    success: boolean
    count: number
    date: string
    error?: string
  }> {
    await this.ensureSeed()

    const todayStr = DateTime.now().toFormat('yyyy-MM-dd')
    const url = 'https://www.tcmb.gov.tr/kurlar/today.xml'

    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Atlas-ERP/2.0 TCMB Exchange Rate Engine)',
          'Accept': 'application/xml, text/xml, */*',
        },
        signal: AbortSignal.timeout(8000),
      })

      if (!response.ok) {
        throw new Error(`TCMB servisi yanıt vermedi: HTTP ${response.status}`)
      }

      const xmlText = await response.text()
      const parsedRates = this.parseTcmbXml(xmlText)

      if (parsedRates.length === 0) {
        throw new Error('TCMB XML formatı ayrıştırılamadı.')
      }

      let updatedCount = 0

      // Baz para birimini kontrol et (varsayılan TRY)
      const baseCurrency = await this.getBaseCurrency()
      const isTryBase = baseCurrency.code === 'TRY'

      for (const tcmbRate of parsedRates) {
        let currency = await Currency.query().where('code', tcmbRate.code).first()
        const effectiveRate = isTryBase ? tcmbRate.forexSelling : 1 / tcmbRate.forexSelling
        const inverseRate = effectiveRate > 0 ? 1 / effectiveRate : 1.0

        if (!currency) {
          // Sistemde olmayan aktif para birimini ekle
          currency = await Currency.create({
            code: tcmbRate.code,
            name: tcmbRate.name,
            symbol: this.getSymbolForCode(tcmbRate.code),
            rate: effectiveRate,
            inverseRate: inverseRate,
            rounding: 0.01,
            decimalPlaces: 2,
            position: tcmbRate.code === 'USD' || tcmbRate.code === 'GBP' ? 'before' : 'after',
            isBase: false,
            isActive: ['USD', 'EUR', 'GBP', 'CHF'].includes(tcmbRate.code),
          })
        } else {
          if (!currency.isBase) {
            currency.rate = effectiveRate
            currency.inverseRate = inverseRate
            await currency.save()
          }
        }

        // res_currency_rates tablosuna günlük kur kaydını upsert et
        const existingRate = await CurrencyRate.query()
          .where('currencyId', currency.id)
          .where('date', todayStr)
          .first()

        if (existingRate) {
          existingRate.forexBuying = tcmbRate.forexBuying
          existingRate.forexSelling = tcmbRate.forexSelling
          existingRate.banknoteBuying = tcmbRate.banknoteBuying
          existingRate.banknoteSelling = tcmbRate.banknoteSelling
          existingRate.rate = tcmbRate.forexSelling
          existingRate.inverseRate = tcmbRate.forexSelling > 0 ? 1 / tcmbRate.forexSelling : 1.0
          existingRate.source = 'TCMB'
          await existingRate.save()
        } else {
          await CurrencyRate.create({
            currencyId: currency.id,
            date: todayStr,
            forexBuying: tcmbRate.forexBuying,
            forexSelling: tcmbRate.forexSelling,
            banknoteBuying: tcmbRate.banknoteBuying,
            banknoteSelling: tcmbRate.banknoteSelling,
            rate: tcmbRate.forexSelling,
            inverseRate: tcmbRate.forexSelling > 0 ? 1 / tcmbRate.forexSelling : 1.0,
            source: 'TCMB',
          })
        }

        updatedCount++
      }

      return { success: true, count: updatedCount, date: todayStr }
    } catch (err: unknown) {
      // Hata durumunda (örneğin offline ortamda), yerel veritabanı kurlarını koru
      return {
        success: false,
        count: 0,
        date: todayStr,
        error: (err as Error)?.message || 'TCMB kurları çekilirken bir hata oluştu.',
      }
    }
  }

  /**
   * 🔍 TCMB XML Verisini Regex ile Sağlam Şekilde Ayrıştırma
   */
  private parseTcmbXml(xml: string): TcmbParsedRate[] {
    const results: TcmbParsedRate[] = []
    const currencyRegex = /<Currency\s+[^>]*CurrencyCode="([A-Z]{3})"[^>]*>([\s\S]*?)<\/Currency>/gi

    let match: RegExpExecArray | null
    while ((match = currencyRegex.exec(xml)) !== null) {
      const code = match[1].trim()
      const content = match[2]

      const extractTag = (tag: string): string | null => {
        const tagRegex = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i')
        const tagMatch = tagRegex.exec(content)
        return tagMatch ? tagMatch[1].trim() : null
      }

      const parseNum = (val: string | null): number | null => {
        if (!val || val === '') return null
        const num = Number.parseFloat(val.replace(',', '.'))
        return isNaN(num) ? null : num
      }

      const name = extractTag('Isim') || extractTag('CurrencyName') || code
      const forexBuying = parseNum(extractTag('ForexBuying')) || 0
      const forexSelling = parseNum(extractTag('ForexSelling')) || forexBuying
      const banknoteBuying = parseNum(extractTag('BanknoteBuying'))
      const banknoteSelling = parseNum(extractTag('BanknoteSelling'))
      const crossRateUSD = parseNum(extractTag('CrossRateUSD'))
      const crossRateOther = parseNum(extractTag('CrossRateOther'))

      if (code && forexSelling > 0) {
        results.push({
          code,
          name,
          forexBuying,
          forexSelling,
          banknoteBuying,
          banknoteSelling,
          crossRateUSD,
          crossRateOther,
        })
      }
    }

    return results
  }

  /**
   * 💱 İki Para Birimi Arasında Anlık Çevrim
   * Formül: Amount in Base = Amount * (FromRate) -> Target = Amount in Base / ToRate
   */
  async convert(
    amount: number,
    fromCode: string,
    toCode: string,
    _date?: string
  ): Promise<{ convertedAmount: number; rate: number; fromCode: string; toCode: string }> {
    if (fromCode === toCode || amount === 0) {
      return { convertedAmount: amount, rate: 1.0, fromCode, toCode }
    }

    await this.ensureSeed()

    const fromCurr = await Currency.query().where('code', fromCode).first()
    const toCurr = await Currency.query().where('code', toCode).first()

    const fromRate = fromCurr ? Number(fromCurr.rate) : 1.0
    const toRate = toCurr ? Number(toCurr.rate) : 1.0

    // Örn: 100 USD (fromRate: 34.50) -> TRY (toRate: 1.0) => 100 * 34.50 / 1.0 = 3450 TRY
    // Örn: 3450 TRY (fromRate: 1.0) -> USD (toRate: 34.50) => 3450 * 1.0 / 34.50 = 100 USD
    // Örn: 100 EUR (fromRate: 37.50) -> USD (toRate: 34.50) => 100 * 37.50 / 34.50 = 108.69 USD
    const exchangeRate = fromRate / toRate
    const convertedAmount = Math.round(amount * exchangeRate * 100) / 100

    return {
      convertedAmount,
      rate: Math.round(exchangeRate * 10000) / 10000,
      fromCode,
      toCode,
    }
  }

  /**
   * 🧮 Odoo res.currency._compute standardı
   * Bir para biriminden diğerine çevrim yapar ve hedef para biriminin rounding / decimal_places değerine göre yuvarlar.
   */
  async compute(
    fromAmount: number,
    fromCurrency: Currency,
    toCurrency: Currency,
    round: boolean = true
  ): Promise<number> {
    if (fromCurrency.id === toCurrency.id || fromAmount === 0) {
      return fromAmount
    }

    const fromRate = Number(fromCurrency.rate) || 1.0
    const toRate = Number(toCurrency.rate) || 1.0

    const converted = fromAmount * (fromRate / toRate)

    if (round) {
      const decimals = toCurrency.decimalPlaces || 2
      const factor = Math.pow(10, decimals)
      return Math.round(converted * factor) / factor
    }

    return converted
  }

  /**
   * 🏢 Şirket Baz Para Birimini Getir
   */
  async getBaseCurrency(): Promise<Currency> {
    await this.ensureSeed()
    let base = await Currency.query().where('isBase', true).first()
    if (!base) {
      base = await Currency.query().where('code', 'TRY').first()
      if (base) {
        base.isBase = true
        await base.save()
      } else {
        base = await Currency.create({
          code: 'TRY',
          name: 'Türk Lirası',
          symbol: '₺',
          rate: 1.0,
          rounding: 0.01,
          isBase: true,
          isActive: true,
        })
      }
    }
    return base
  }

  /**
   * 🏷️ Aktif Para Birimlerini Listele
   */
  async getActiveCurrencies(): Promise<Currency[]> {
    await this.ensureSeed()
    return Currency.query().where('isActive', true).orderBy('isBase', 'desc').orderBy('code', 'asc')
  }

  /**
   * 📋 Tüm Para Birimlerini Listele (Yönetim Paneli)
   */
  async getAllCurrencies(): Promise<Currency[]> {
    await this.ensureSeed()
    return Currency.query()
      .orderBy('isBase', 'desc')
      .orderBy('isActive', 'desc')
      .orderBy('code', 'asc')
  }

  /**
   * 🔄 Yeni Baz Para Birimi Belirle
   */
  async setBaseCurrency(code: string): Promise<Currency> {
    await this.ensureSeed()
    const target = await Currency.query().where('code', code).firstOrFail()
    const oldBase = await this.getBaseCurrency()

    if (oldBase.id === target.id) return target

    const newBaseRate = Number(target.rate) || 1.0

    // Eski bazları kaldır
    await Currency.query().update({ isBase: false })

    // Tüm kurları yeni baza göre yeniden oranla
    const all = await Currency.all()
    for (const curr of all) {
      if (curr.id === target.id) {
        curr.isBase = true
        curr.isActive = true
        curr.rate = 1.0
      } else {
        curr.rate = Number(curr.rate) / newBaseRate
      }
      await curr.save()
    }

    return target
  }

  /**
   * 💵 Para Birimi Sembol Yardımcısı
   */
  getSymbolForCode(code: string): string {
    return CURRENCY_SYMBOLS[code] || code
  }

  /**
   * 💰 Para Tutarı Formatlama (Örn: ₺1.250,50 veya $1,250.50)
   */
  formatMoney(amount: number | null | undefined, currencyCode: string = 'TRY'): string {
    const val = Number(amount) || 0
    const symbol = this.getSymbolForCode(currencyCode)
    const formatted = val.toLocaleString('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
    return `${symbol}${formatted}`
  }

  /**
   * 📅 Belirli Bir Tarihteki Kuru Getir (Odoo get_rate_at_date standardı)
   * Eğer o güne ait kur yoksa (hafta sonu / tatil vb.), o tarihten önceki en son geçerli kuru getirir.
   */
  async getRateAtDate(
    identifier: string | number,
    date?: string,
    client?: any
  ): Promise<{
    rate: number
    inverseRate: number
    date: string
    source: string
    forexBuying: number | null
    forexSelling: number | null
  } | null> {
    if (!client) {
      await this.ensureSeed()
    }
    let currency: Currency | null = null
    const cQuery = client ? Currency.query({ client }) : Currency.query()
    if (typeof identifier === 'number') {
      currency = await cQuery.where('id', identifier).first()
    } else {
      currency = await cQuery.where('code', identifier).first()
    }
    if (!currency) return null

    if (currency.isBase) {
      return {
        rate: 1.0,
        inverseRate: 1.0,
        date: date || DateTime.now().toFormat('yyyy-MM-dd'),
        source: 'BASE',
        forexBuying: 1.0,
        forexSelling: 1.0,
      }
    }

    const query = client
      ? CurrencyRate.query({ client }).where('currencyId', currency.id)
      : CurrencyRate.query().where('currencyId', currency.id)
    if (date) {
      query.where('date', '<=', date)
    }
    const rateRecord = await query.orderBy('date', 'desc').first()

    if (rateRecord) {
      const rateVal = Number(rateRecord.rate)
      const invVal = Number(rateRecord.inverseRate) || (rateVal > 0 ? 1 / rateVal : 1.0)
      return {
        rate: rateVal,
        inverseRate: invVal,
        date: rateRecord.date,
        source: rateRecord.source,
        forexBuying: rateRecord.forexBuying ? Number(rateRecord.forexBuying) : null,
        forexSelling: rateRecord.forexSelling ? Number(rateRecord.forexSelling) : null,
      }
    }

    const currentRate = Number(currency.rate) || 1.0
    return {
      rate: currentRate,
      inverseRate: Number(currency.inverseRate) || (currentRate > 0 ? 1 / currentRate : 1.0),
      date: DateTime.now().toFormat('yyyy-MM-dd'),
      source: 'SYSTEM',
      forexBuying: currentRate,
      forexSelling: currentRate,
    }
  }

  /**
   * ✍️ Manuel Kur Girişi veya Güncelleme (Odoo res.currency.rate standardı)
   */
  async addOrUpdateRate(
    currencyId: number,
    data: {
      date: string
      rate: number
      forexBuying?: number
      forexSelling?: number
      banknoteBuying?: number
      banknoteSelling?: number
      source?: string
    }
  ): Promise<CurrencyRate> {
    const currency = await Currency.findOrFail(currencyId)
    const rate = Number(data.rate)
    const inverseRate = rate > 0 ? 1 / rate : 1.0

    let existingRate = await CurrencyRate.query()
      .where('currencyId', currency.id)
      .where('date', data.date)
      .first()

    if (existingRate) {
      existingRate.rate = rate
      existingRate.inverseRate = inverseRate
      existingRate.forexBuying = data.forexBuying ?? rate
      existingRate.forexSelling = data.forexSelling ?? rate
      existingRate.banknoteBuying = data.banknoteBuying ?? null
      existingRate.banknoteSelling = data.banknoteSelling ?? null
      existingRate.source = data.source || 'MANUAL'
      await existingRate.save()
    } else {
      existingRate = await CurrencyRate.create({
        currencyId: currency.id,
        date: data.date,
        rate: rate,
        inverseRate: inverseRate,
        forexBuying: data.forexBuying ?? rate,
        forexSelling: data.forexSelling ?? rate,
        banknoteBuying: data.banknoteBuying ?? null,
        banknoteSelling: data.banknoteSelling ?? null,
        source: data.source || 'MANUAL',
      })
    }

    // Güncel kura eşit veya daha yeni ise currency tablosunu da güncelle
    const todayStr = DateTime.now().toFormat('yyyy-MM-dd')
    if (data.date >= todayStr && !currency.isBase) {
      currency.rate = rate
      currency.inverseRate = inverseRate
      await currency.save()
    }

    return existingRate
  }

  /**
   * 🗑️ Kur Kaydını Sil
   */
  async deleteRate(rateId: number): Promise<boolean> {
    const rate = await CurrencyRate.find(rateId)
    if (!rate) return false
    await rate.delete()
    return true
  }
}

export const currencyService = new CurrencyService()
export default currencyService
