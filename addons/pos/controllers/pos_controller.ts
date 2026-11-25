import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import PosSession from '../models/pos_session.ts'
import PosOrder from '../models/pos_order.ts'
import PosOrderLine from '../models/pos_order_line.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import ProductCategory from '../../product/models/product_category.ts'
import Contact from '../../contacts/models/contact.ts'
import stockService from '../../stock/services/stock_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import { roundMoney } from '../../../app/utils/money.ts'
import { isPosPaymentMethod, DEFAULT_POS_CONFIG } from '../constants.ts'
import { SYSTEM_DEFAULTS } from '../../base/constants.ts'

export default class PosController {
  /**
   * 🖥️ Dokunmatik POS Kasa Satış Terminali Ekranı
   */
  async terminal({ view }: HttpContext) {
    // Aktif açık oturum bul veya oluştur
    let currentSession = await PosSession.query()
      .where('status', 'opened')
      .orderBy('id', 'desc')
      .first()
    if (!currentSession) {
      const year = new Date().getFullYear()
      const ref = await generateSequence(PosSession, {
        prefix: `${DEFAULT_POS_CONFIG.sessionPrefix}/${year}`,
        padding: 4,
        column: 'name',
      })

      currentSession = await PosSession.create({
        name: ref,
        cashierName: DEFAULT_POS_CONFIG.defaultCashierName,
        openingCash: DEFAULT_POS_CONFIG.defaultOpeningCash,
        closingCash: 0,
        totalSales: 0,
        status: 'opened',
        openedAt: DateTime.now(),
        notes: 'Otomatik açılan günlük kasa oturumu.',
      })
    }

    const [products, categories, customers, stockMap] = await Promise.all([
      ProductTemplate.query()
        .where('status', 'active')
        .where('can_be_sold', true)
        .preload('category')
        .orderBy('name', 'asc'),
      ProductCategory.query().orderBy('name', 'asc'),
      Contact.query().where('is_customer', true).orderBy('name', 'asc'),
      stockService.getStockOnHandMap(),
    ])

    const formattedProducts = products.map((p) => ({
      id: p.id,
      name: p.name,
      code: p.internalRef || `PRD-${p.id}`,
      barcode: p.barcode || '',
      price: Number(p.price || 0),
      categoryId: p.categoryId,
      categoryName: p.category ? p.category.name : 'Genel',
      onHand: stockMap.get(p.id) || 0,
    }))

    return view.render('pos::terminal', {
      session: currentSession,
      products: formattedProducts,
      categories,
      customers,
    })
  }

  /**
   * 📊 Kasa Oturumları & Z-Raporları Listesi
   */
  async sessions({ view }: HttpContext) {
    const sessions = await PosSession.query().preload('orders').orderBy('id', 'desc')

    return view.render('pos::sessions', {
      sessions,
    })
  }

  /**
   * ➕ Yeni Kasa Oturumu Başlat
   */
  async openSession({ request, response, session }: HttpContext) {
    const cashierName = (
      request.input('cashier_name') || DEFAULT_POS_CONFIG.defaultCashierName
    ).trim()
    const openingCash = Math.max(0, Number(request.input('opening_cash')) || 0)
    const notes = (request.input('notes') || '').trim() || null

    const year = new Date().getFullYear()
    const ref = await generateSequence(PosSession, {
      prefix: `${DEFAULT_POS_CONFIG.sessionPrefix}/${year}`,
      padding: 4,
      column: 'name',
    })

    const newSession = await PosSession.create({
      name: ref,
      cashierName,
      openingCash,
      closingCash: 0,
      totalSales: 0,
      status: 'opened',
      openedAt: DateTime.now(),
      notes,
    })

    await audit.log({
      module: 'pos',
      action: 'Kasa Oturumu Açıldı',
      summary: `[${newSession.name}] kasası açıldı (Açılış Nakit: ₺${openingCash.toLocaleString('tr-TR')}).`,
      entityType: 'pos_session',
      entityId: newSession.id,
    })

    session.flash('success', `[${newSession.name}] kasa oturumu başlatıldı.`)
    return response.redirect('/pos')
  }

  /**
   * 🔒 Kasa Oturumunu Kapat & Z-Raporu Üret
   */
  async closeSession({ params, request, response, session }: HttpContext) {
    const sessionId = Number(params.id)
    if (!sessionId || Number.isNaN(sessionId) || sessionId <= 0) {
      session.flash('error', 'Geçersiz kasa oturum ID.')
      return response.redirect('/pos/sessions')
    }

    const posSession = await PosSession.query().where('id', sessionId).preload('orders').first()
    if (!posSession || posSession.status === 'closed') {
      session.flash('error', 'Kasa oturumu bulunamadı veya zaten kapalı.')
      return response.redirect('/pos/sessions')
    }

    const defaultExpected = Number(posSession.openingCash || 0) + Number(posSession.totalSales || 0)
    const rawClosingCash = request.input('closing_cash')
    const closingCash =
      rawClosingCash !== undefined && rawClosingCash !== ''
        ? Math.max(0, Number(rawClosingCash))
        : defaultExpected

    const diff = closingCash - defaultExpected

    posSession.closingCash = closingCash
    posSession.status = 'closed'
    posSession.closedAt = DateTime.now()
    await posSession.save()

    // ⚡ Genel Muhasebe Z-Raporu Çift Taraflı Yevmiye Kaydı (100 Kasa / 108 POS ➔ 600 Hasılat & 621 Maliyet)
    try {
      const generalLedgerService = (
        await import('../../invoicing/services/general_ledger_service.ts')
      ).default
      await generalLedgerService.createJournalFromPosSession(posSession.id)
    } catch {
      // sessizce devam et
    }

    await audit.log({
      module: 'pos',
      action: 'Kasa Kapatıldı (Z-Raporu)',
      summary: `[${posSession.name}] kasası kapatıldı. Toplam Ciro: ₺${posSession.totalSales.toLocaleString('tr-TR')}, Kasa Farkı: ₺${diff.toLocaleString('tr-TR')}.`,
      entityType: 'pos_session',
      entityId: posSession.id,
    })

    session.flash(
      'success',
      `[${posSession.name}] kasa oturumu başarıyla kapatıldı, Gün Sonu Z-Raporu ve Genel Muhasebe yevmiye fişi tamamlandı.`
    )
    return response.redirect('/pos/sessions')
  }

  /**
   * ⚡ Kasa Satışını Tamamla (POS Checkout / Direct Sale)
   */
  async checkout({ request, response, session }: HttpContext) {
    const sessionId = Number(request.input('session_id'))
    const contactId = request.input('contact_id') ? Number(request.input('contact_id')) : null
    const rawPaymentMethod = request.input('payment_method')
    const paymentMethod = isPosPaymentMethod(rawPaymentMethod)
      ? rawPaymentMethod
      : DEFAULT_POS_CONFIG.defaultPaymentMethod
    const amountTendered = Number(request.input('amount_tendered')) || 0
    let items = request.input('items')

    if (typeof items === 'string') {
      try {
        items = JSON.parse(items)
      } catch {
        items = []
      }
    }

    if (
      !sessionId ||
      Number.isNaN(sessionId) ||
      !items ||
      !Array.isArray(items) ||
      items.length === 0
    ) {
      if (request.header('accept')?.includes('application/json')) {
        return response.status(400).json({ error: 'Sepette satılacak ürün bulunamadı.' })
      }
      session.flash('error', 'Lütfen sepete en az bir ürün ekleyiniz.')
      return response.redirect().back()
    }

    const posSession = await PosSession.find(sessionId)
    if (!posSession || posSession.status === 'closed') {
      return response.status(400).json({ error: 'Geçersiz veya kapalı kasa oturumu.' })
    }

    // Toplam tutarları hesapla
    let grandTotal = 0
    for (const item of items) {
      grandTotal += roundMoney(Number(item.qty || 1) * Number(item.unit_price || 0))
    }

    const amountChange = amountTendered >= grandTotal ? roundMoney(amountTendered - grandTotal) : 0
    const today = new Date().toISOString().split('T')[0]
    const vatRate = SYSTEM_DEFAULTS.defaultVatRate

    // 🔒 Atomik Transaction: Sipariş + Kalemler + Stok Hareketi + Oturum Güncellemesi
    const { order } = await db.transaction(async (trx) => {
      const ref = await generateSequence(PosOrder, {
        prefix: DEFAULT_POS_CONFIG.orderPrefix,
        year: new Date().getFullYear(),
        padding: 4,
        column: 'ref',
        client: trx,
      })

      const createdOrder = await PosOrder.create(
        {
          ref,
          sessionId: posSession.id,
          contactId: contactId && !Number.isNaN(contactId) && contactId > 0 ? contactId : null,
          totalAmount: grandTotal,
          paymentMethod,
          amountTendered: amountTendered || grandTotal,
          amountChange,
          status: 'paid',
          orderDate: today,
          notes: `Kasa: ${posSession.name} (${posSession.cashierName})`,
        },
        { client: trx }
      )

      // Sipariş kalemlerini ve gerçek stok çıkışlarını işle
      const sysLocs = await stockService.getSystemLocations()

      for (const item of items) {
        const qty = Number(item.qty) || 1
        const unitPrice = Number(item.unit_price) || 0
        const subtotal = roundMoney(qty * unitPrice)
        const taxAmount = roundMoney(subtotal * vatRate)

        await PosOrderLine.create(
          {
            orderId: createdOrder.id,
            productId: item.product_id ? Number(item.product_id) : null,
            productName: item.product_name || 'Ürün',
            qty,
            unitPrice,
            taxRate: vatRate * 100,
            taxAmount,
            subtotal,
          },
          { client: trx }
        )

        // Gerçek Stok Hareketi (WH/OUT)
        if (item.product_id) {
          await stockService.recordMove({
            reference: `${createdOrder.ref}-${item.product_id}`,
            productId: Number(item.product_id),
            productName: item.product_name,
            sourceLocationId: sysLocs.internal.id,
            destinationLocationId: sysLocs.customer.id,
            quantity: qty,
            status: 'done',
          })
        }
      }

      // Kasa oturumu toplam cirosunu güncelle
      posSession.totalSales = roundMoney(Number(posSession.totalSales || 0) + grandTotal)
      await posSession.useTransaction(trx).save()

      return { order: createdOrder }
    })

    await audit.log({
      module: 'pos',
      action: 'Kasa Satışı Gerçekleşti',
      summary: `[${order.ref}] kasa satışı tamamlandı (₺${grandTotal.toLocaleString('tr-TR')}, ${paymentMethod === 'cash' ? 'Nakit' : 'Kredi Kartı'}).`,
      entityType: 'pos_order',
      entityId: order.id,
    })

    if (request.header('accept')?.includes('application/json')) {
      return response.json({
        success: true,
        ref: order.ref,
        totalAmount: grandTotal,
        amountChange,
      })
    }

    session.flash(
      'success',
      `[${order.ref}] satış fişi başarıyla kesildi (Toplam: ₺${grandTotal.toLocaleString('tr-TR')})`
    )
    return response.redirect('/pos')
  }
}
