import DmsDocument, { type ExtractedInvoiceLine } from '../models/dms_document.ts'
import Contact from '../../contacts/models/contact.ts'
import Invoice from '../models/invoice.ts'
import InvoiceLine from '../models/invoice_line.ts'
import invoicingService from './invoicing_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import db from '@adonisjs/lucid/services/db'

export interface OcrParseResult {
  ref: string
  date: string
  supplierName: string
  taxId: string
  untaxedAmount: number
  taxAmount: number
  totalAmount: number
  lines: ExtractedInvoiceLine[]
}

export class InvoiceOcrService {
  /**
   * 🤖 Akıllı Metin & OCR Ayrıştırıcı (Heuristic AI Invoice Parser)
   */
  parseInvoiceText(text: string): OcrParseResult {
    // 1. Fatura Numarası Arama (GİB / Kurumsal Seri No)
    let ref = ''
    const refMatch =
      text.match(
        /(?:Fatura\s*No|FATURA\s*NO|Belge\s*No|Invoice\s*No|Ref)[:\s]*([A-Z0-9\-_]{5,20})/i
      ) ||
      text.match(/\b([A-Z]{3}202[0-9]{10,13})\b/) ||
      text.match(/\b(FAT-[0-9]{4}-[0-9]{3,6})\b/) ||
      text.match(/\b(GIB[0-9]{13})\b/)
    if (refMatch) {
      ref = refMatch[1]
    } else {
      ref = `BILL-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`
    }

    // 2. Fatura Tarihi Arama
    let date = new Date().toISOString().split('T')[0]
    const dateMatch =
      text.match(/(?:Tarih|TARİH|Date)[:\s]*([0-9]{2}[\./\-][0-9]{2}[\./\-][0-9]{4})/i) ||
      text.match(/\b([0-9]{4}-[0-9]{2}-[0-9]{2})\b/) ||
      text.match(/\b([0-9]{2}\.[0-9]{2}\.202[0-9])\b/)
    if (dateMatch) {
      const rawDate = dateMatch[1]
      if (rawDate.includes('.')) {
        const parts = rawDate.split('.')
        date = `${parts[2]}-${parts[1]}-${parts[0]}`
      } else if (rawDate.includes('/')) {
        const parts = rawDate.split('/')
        date = `${parts[2]}-${parts[1]}-${parts[0]}`
      } else {
        date = rawDate
      }
    }

    // 3. VKN / TCKN Arama (10 veya 11 Hane)
    let taxId = ''
    const vknMatch =
      text.match(/(?:VKN|TCKN|Vergi\s*No|Vergi\s*Kimlik\s*No)[:\s]*([0-9]{10,11})/i) ||
      text.match(/\b([0-9]{10})\b/)
    if (vknMatch) {
      taxId = vknMatch[1]
    }

    // 4. Tedarikçi Ünvanı Arama
    let supplierName = 'Bilinmeyen Tedarikçi'
    const companyMatch =
      text.match(/(?:SATICI|FİRMA|ŞİRKET|Tedarikçi|Supplier)[:\s]*([^\n\r]{3,60})/i) ||
      text.match(
        /([A-ZÇĞİÖŞÜa-zçğıöşü0-9\s]{4,40}\s*(?:A\.Ş\.|LTD\.\s*ŞTİ\.|Anonim Şirketi|Limited Şirketi|San\. ve Tic\.))/i
      )
    if (companyMatch) {
      supplierName = companyMatch[1].trim()
    }

    // 5. Tutarları Arama (Genel Toplam, KDV, Matrah)
    let totalAmount = 0
    let taxAmount = 0
    let untaxedAmount = 0

    const totalMatch = text.match(
      /(?:Genel\s*Toplam|ÖDENECEK\s*TUTAR|Toplam\s*Tutar|Total|TOPLAM)[:\s]*₺?\s*([0-9\.,]+)/i
    )
    if (totalMatch) {
      totalAmount = this.cleanMoneyString(totalMatch[1])
    }

    const taxMatch = text.match(
      /(?:KDV\s*Tutarı|Hesaplanan\s*KDV|KDV\s*Toplamı|Tax)[:\s]*₺?\s*([0-9\.,]+)/i
    )
    if (taxMatch) {
      taxAmount = this.cleanMoneyString(taxMatch[1])
    }

    const untaxedMatch = text.match(
      /(?:Matrah|Mal\s*Hizmet\s*Toplamı|Ara\s*Toplam|Subtotal)[:\s]*₺?\s*([0-9\.,]+)/i
    )
    if (untaxedMatch) {
      untaxedAmount = this.cleanMoneyString(untaxedMatch[1])
    }

    // Eksik tutarlar varsa mantıksal türetim
    if (totalAmount > 0 && taxAmount === 0 && untaxedAmount === 0) {
      untaxedAmount = Number((totalAmount / 1.2).toFixed(2))
      taxAmount = Number((totalAmount - untaxedAmount).toFixed(2))
    } else if (untaxedAmount > 0 && totalAmount === 0) {
      taxAmount = Number((untaxedAmount * 0.2).toFixed(2))
      totalAmount = Number((untaxedAmount + taxAmount).toFixed(2))
    }

    // 6. Fatura Kalemleri (Lines Heuristic)
    const lines: ExtractedInvoiceLine[] = []
    const linesRegex =
      /(?:Kalem|Ürün|Hizmet|Item)\s*[:\-]?\s*([^\n\r,]+)[,\s]+([0-9]+)\s*Adet[,\s]+₺?([0-9\.,]+)/gi
    let match
    while ((match = linesRegex.exec(text)) !== null) {
      const pName = match[1].trim()
      const qty = Number(match[2]) || 1
      const uPrice = this.cleanMoneyString(match[3])
      const subtotal = Number((qty * uPrice).toFixed(2))
      lines.push({
        productName: pName,
        qty,
        unitPrice: uPrice,
        taxRate: 20,
        subtotal,
      })
    }

    if (lines.length === 0 && totalAmount > 0) {
      lines.push({
        productName: `${supplierName} - Fatura Hizmet / Mal Bedeli`,
        qty: 1,
        unitPrice: untaxedAmount || totalAmount,
        taxRate: 20,
        subtotal: untaxedAmount || totalAmount,
      })
    }

    return {
      ref,
      date,
      supplierName,
      taxId,
      untaxedAmount,
      taxAmount,
      totalAmount,
      lines,
    }
  }

  private cleanMoneyString(val: string): number {
    if (!val) return 0
    let clean = val.replace(/[^\d,\.]/g, '').trim()
    if (clean.includes('.') && clean.includes(',')) {
      // 1.250,50 -> 1250.50
      clean = clean.replace(/\./g, '').replace(',', '.')
    } else if (clean.includes(',')) {
      clean = clean.replace(',', '.')
    }
    return Number.parseFloat(clean) || 0
  }

  /**
   * 🔍 Tedarikçi Eşleştirme Motoru (VKN veya İsim Benzerliği)
   */
  async matchSupplier(supplierName: string, taxId?: string): Promise<Contact | null> {
    if (taxId) {
      const contactByTax = await Contact.query().where('taxId', taxId).first()
      if (contactByTax) return contactByTax
    }

    if (supplierName && supplierName !== 'Bilinmeyen Tedarikçi') {
      const contactByName = await Contact.query()
        .whereILike('name', `%${supplierName.split(' ')[0]}%`)
        .orWhereILike('company', `%${supplierName.split(' ')[0]}%`)
        .first()
      if (contactByName) return contactByName
    }

    return null
  }

  /**
   * ⚡ Ayrıştırılmış Belgeyi Gerçek Tedarikçi Faturasına Dönüştürür (Convert to Bill)
   */
  async convertToSupplierBill(
    documentId: number,
    data: {
      contactId: number
      ref: string
      invoiceDate: string
      dueDate?: string
      notes?: string
      lines: Array<{
        productName: string
        qty: number
        unitPrice: number
        taxRate: number
      }>
    }
  ): Promise<Invoice> {
    const document = await DmsDocument.findOrFail(documentId)

    let totalUntaxed = 0
    let totalTax = 0

    const computedLines = data.lines.map((l) => {
      const qty = Number(l.qty) || 1
      const unitPrice = Number(l.unitPrice) || 0
      const taxRate = Number(l.taxRate) || 20
      const subtotal = Number((qty * unitPrice).toFixed(2))
      const taxAmount = Number((subtotal * (taxRate / 100)).toFixed(2))

      totalUntaxed += subtotal
      totalTax += taxAmount

      return {
        productName: l.productName,
        qty,
        unitPrice,
        taxRate,
        taxAmount,
        subtotal,
      }
    })

    const totalAmount = Number((totalUntaxed + totalTax).toFixed(2))

    let invoiceId = 0
    await db.transaction(async (trx) => {
      const invoice = new Invoice()
      invoice.useTransaction(trx)
      invoice.ref = data.ref || (await invoicingService.generateInvoiceReference('in_invoice'))
      invoice.type = 'in_invoice'
      invoice.contactId = data.contactId
      invoice.invoiceDate = data.invoiceDate
      invoice.dueDate = data.dueDate || null
      invoice.status = 'draft'
      invoice.paymentState = 'not_paid'
      invoice.sourceDocument = `DMS-${document.id}`
      invoice.untaxedAmount = totalUntaxed
      invoice.taxAmount = totalTax
      invoice.totalAmount = totalAmount
      invoice.amountPaid = 0
      invoice.amountResidual = totalAmount
      invoice.notes = data.notes || `DMS Belgesi üzerinden OCR ile oluşturuldu (${document.name})`
      await invoice.save()

      invoiceId = invoice.id

      for (const cl of computedLines) {
        const invLine = new InvoiceLine()
        invLine.useTransaction(trx)
        invLine.invoiceId = invoice.id
        invLine.productId = null
        invLine.productName = cl.productName
        invLine.qty = cl.qty
        invLine.unitPrice = cl.unitPrice
        invLine.taxRate = cl.taxRate
        invLine.taxAmount = cl.taxAmount
        invLine.subtotal = cl.subtotal
        await invLine.save()
      }

      // DMS Dökümanını güncelle
      document.useTransaction(trx)
      document.status = 'converted_to_bill'
      document.convertedInvoiceId = invoice.id
      await document.save()
    })

    const createdBill = await Invoice.findOrFail(invoiceId)

    await audit.log({
      module: 'invoicing',
      action: 'DMS OCR Fatura Oluşturuldu',
      summary: `"${document.name}" belgesi ayrıştırılarak "${createdBill.ref}" tedarikçi faturasına dönüştürüldü.`,
      entityType: 'invoice',
      entityId: createdBill.id,
    })

    return createdBill
  }
}

export const invoiceOcrService = new InvoiceOcrService()
export default invoiceOcrService
