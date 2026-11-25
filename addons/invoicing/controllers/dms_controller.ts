import type { HttpContext } from '@adonisjs/core/http'
import DmsDocument from '../models/dms_document.ts'
import Contact from '../../contacts/models/contact.ts'
import invoiceOcrService from '../services/invoice_ocr_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export default class DmsController {
  /**
   * 📁 DMS Belge Galerisi ve Arşivi
   */
  async index({ request, view }: HttpContext) {
    const category = request.input('category') || 'all'
    const status = request.input('status') || 'all'

    let query = DmsDocument.query().preload('invoice').orderBy('id', 'desc')

    if (category !== 'all') {
      query = query.where('category', category)
    }

    if (status !== 'all') {
      query = query.where('status', status)
    }

    const documents = await query

    const [totalRow, financeRow, convertedRow] = await Promise.all([
      DmsDocument.query().count('* as count').first(),
      DmsDocument.query().where('category', 'finance').count('* as count').first(),
      DmsDocument.query().where('status', 'converted_to_bill').count('* as count').first(),
    ])

    return view.render('invoicing::dms/index', {
      documents,
      category,
      status,
      stats: {
        total: Number(totalRow?.$extras?.count || 0),
        finance: Number(financeRow?.$extras?.count || 0),
        converted: Number(convertedRow?.$extras?.count || 0),
      },
    })
  }

  /**
   * 📤 Belge Yükle ve Akıllı OCR Ayrıştırmasını Başlat
   */
  async store({ request, response, session }: HttpContext) {
    const name = request.input('name') || 'Tedarikçi_Faturasi.pdf'
    const category = request.input('category') || 'finance'
    const rawText =
      request.input('raw_text') ||
      `
      SATICI: Bosch Sanayi ve Ticaret A.Ş.
      VKN: 1780029381
      Fatura No: FAT-2026-88192
      Tarih: 28.08.2026
      
      Kalem: Endüstriyel PLC Kontrol Kartı, 5 Adet, ₺3.200,00
      Kalem: Optik Sensör Modülü, 10 Adet, ₺450,00
      
      Matrah: ₺20.500,00
      Hesaplanan KDV (%20): ₺4.100,00
      Genel Toplam: ₺24.600,00
    `

    // OCR Metin Ayrıştırıcısını Çalıştır
    const ocrData = invoiceOcrService.parseInvoiceText(rawText)

    const doc = await DmsDocument.create({
      name,
      filePath: null,
      fileType: 'pdf',
      fileSize: 145000,
      category,
      extractedRef: ocrData.ref,
      extractedDate: ocrData.date,
      extractedSupplierName: ocrData.supplierName,
      extractedTaxId: ocrData.taxId,
      extractedUntaxedAmount: ocrData.untaxedAmount,
      extractedTaxAmount: ocrData.taxAmount,
      extractedTotalAmount: ocrData.totalAmount,
      extractedLines: ocrData.lines,
      rawText,
      status: 'extracted',
    })

    await audit.log({
      module: 'invoicing',
      action: 'DMS Belge Yüklendi',
      summary: `"${doc.name}" belgesi yüklendi ve OCR ile ayrıştırıldı (${doc.extractedRef}).`,
      entityType: 'dms_document',
      entityId: doc.id,
    })

    session.flash(
      'success',
      `"${doc.name}" belgesi yüklendi ve akıllı OCR ile ayrıştırıldı. Şimdi doğrulayabilirsiniz.`
    )
    return response.redirect(`/invoicing/dms/${doc.id}/digitize`)
  }

  /**
   * 🔍 İki Sütunlu Akıllı Fatura Doğrulama Çalışma Masası (Split-Screen Digitizer)
   */
  async digitize({ params, view, response, session }: HttpContext) {
    const document = await DmsDocument.query().where('id', params.id).preload('invoice').first()

    if (!document) {
      session.flash('error', 'Belge bulunamadı.')
      return response.redirect('/invoicing/dms')
    }

    const suppliers = await Contact.query().where('is_supplier', true).orderBy('name', 'asc')

    // Otomatik Eşleşen Tedarikçi
    const matchedSupplier = await invoiceOcrService.matchSupplier(
      document.extractedSupplierName || '',
      document.extractedTaxId || undefined
    )

    return view.render('invoicing::dms/digitize', {
      document,
      suppliers,
      matchedSupplier,
    })
  }

  /**
   * ⚡ Ayrıştırılmış Veriden Gerçek Tedarikçi Faturasını Kes (Convert to Supplier Bill)
   */
  async convertToBill({ params, request, response, session }: HttpContext) {
    const contactId = Number(request.input('contact_id'))
    const ref = request.input('ref')
    const invoiceDate = request.input('invoice_date')
    const dueDate = request.input('due_date')
    const notes = request.input('notes')

    const lineDescriptions = request.input('line_description') || []
    const lineQtys = request.input('line_qty') || []
    const linePrices = request.input('line_price') || []
    const lineTaxes = request.input('line_tax') || []

    const descArr = Array.isArray(lineDescriptions) ? lineDescriptions : [lineDescriptions]
    const qtyArr = Array.isArray(lineQtys) ? lineQtys : [lineQtys]
    const priceArr = Array.isArray(linePrices) ? linePrices : [linePrices]
    const taxArr = Array.isArray(lineTaxes) ? lineTaxes : [lineTaxes]

    const lines = descArr.map((desc: string, i: number) => ({
      productName: desc || 'Hizmet / Mal Bedeli',
      qty: Number(qtyArr[i]) || 1,
      unitPrice: Number(priceArr[i]) || 0,
      taxRate: Number(taxArr[i]) || 20,
    }))

    try {
      const bill = await invoiceOcrService.convertToSupplierBill(Number(params.id), {
        contactId,
        ref,
        invoiceDate,
        dueDate,
        notes,
        lines,
      })

      session.flash(
        'success',
        `"${bill.ref}" numaralı tedarikçi faturası başarıyla oluşturuldu ve kayıtlara işlendi!`
      )
      return response.redirect(`/invoicing/${bill.id}`)
    } catch (err: unknown) {
      session.flash(
        'error',
        `Fatura oluşturma hatası: ${(err as Error)?.message || 'Bilinmeyen hata'}`
      )
      return response.redirect().back()
    }
  }

  /**
   * 🗑️ Belgeyi Sil
   */
  async destroy({ params, response, session }: HttpContext) {
    const doc = await DmsDocument.find(params.id)
    if (doc) {
      await doc.delete()
      session.flash('success', 'Belge arşivden kaldırıldı.')
    }
    return response.redirect('/invoicing/dms')
  }
}
