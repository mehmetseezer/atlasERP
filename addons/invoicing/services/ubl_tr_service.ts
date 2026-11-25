import crypto from 'node:crypto'
import Invoice from '../models/invoice.ts'

export class UblTrService {
  /**
   * 🆔 Evrensel Tekil Tanımlayıcı (ETTN / UUID v4) Garanti Eder
   */
  ensureInvoiceUuid(invoice: Invoice): string {
    if (invoice.uuid && invoice.uuid.length === 36) {
      return invoice.uuid
    }
    const newUuid = crypto.randomUUID()
    invoice.uuid = newUuid
    return newUuid
  }

  /**
   * 🇹🇷 Gelir İdaresi Başkanlığı (GİB) UBL-TR 1.2 Standart E-Fatura XML Çıktısı Üretir
   */
  async generateUblXml(
    invoiceId: number
  ): Promise<{ xml: string; filename: string; invoice: Invoice }> {
    const invoice = await Invoice.query()
      .where('id', invoiceId)
      .preload('contact')
      .preload('lines')
      .firstOrFail()

    const uuid = this.ensureInvoiceUuid(invoice)
    await invoice.save()

    const supplierVkn = '1234567890'
    const supplierTitle = 'Atlas SCADA ve Endüstriyel Yazılım Teknolojileri A.Ş.'
    const supplierTaxOffice = 'Boğaziçi Kurumlar Vergi Dairesi'
    const supplierCity = 'İstanbul'
    const supplierCountry = 'Türkiye'

    const customer = invoice.contact
    const customerVkn = (
      customer?.taxId ||
      customer?.phone?.replace(/\D/g, '') ||
      '11111111111'
    ).slice(0, 11)
    const customerTitle = customer?.company || customer?.name || 'Muhtelif Müşteri'
    const customerTaxOffice = customer?.city
      ? `${customer.city} Vergi Dairesi`
      : 'Marmara Vergi Dairesi'
    const customerCity = customer?.city || 'İstanbul'
    const customerAddress = customer?.address || 'Merkez Mah. No:1'

    const issueDate = invoice.invoiceDate || new Date().toISOString().split('T')[0]
    const untaxedAmount = Number(invoice.untaxedAmount || 0).toFixed(2)
    const taxAmount = Number(invoice.taxAmount || 0).toFixed(2)
    const totalAmount = Number(invoice.totalAmount || 0).toFixed(2)

    // XML Satırları
    let linesXml = ''
    let lineIdx = 1

    for (const l of invoice.lines) {
      const qty = Number(l.qty || 1).toFixed(2)
      const unitPrice = Number(l.unitPrice || 0).toFixed(2)
      const lineSubtotal = Number(l.subtotal || 0).toFixed(2)
      const lineTax = Number(l.taxAmount || 0).toFixed(2)
      const taxRate = Number(l.taxRate || 20).toFixed(0)

      linesXml += `
  <cac:InvoiceLine>
    <cbc:ID>${lineIdx}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="C62">${qty}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="TRY">${lineSubtotal}</cbc:LineExtensionAmount>
    <cac:TaxTotal>
      <cbc:TaxAmount currencyID="TRY">${lineTax}</cbc:TaxAmount>
      <cac:TaxSubtotal>
        <cbc:TaxableAmount currencyID="TRY">${lineSubtotal}</cbc:TaxableAmount>
        <cbc:TaxAmount currencyID="TRY">${lineTax}</cbc:TaxAmount>
        <cbc:Percent>${taxRate}</cbc:Percent>
        <cac:TaxCategory>
          <cac:TaxScheme>
            <cbc:Name>Katma Değer Vergisi</cbc:Name>
            <cbc:TaxTypeCode>0015</cbc:TaxTypeCode>
          </cac:TaxScheme>
        </cac:TaxCategory>
      </cac:TaxSubtotal>
    </cac:TaxTotal>
    <cac:Item>
      <cbc:Name><![CDATA[${l.productName}]]></cbc:Name>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="TRY">${unitPrice}</cbc:PriceAmount>
    </cac:Price>
  </cac:InvoiceLine>`
      lineIdx++
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:CustomizationID>TR1.2</cbc:CustomizationID>
  <cbc:ProfileID>${invoice.profileId || 'TICARIFATURA'}</cbc:ProfileID>
  <cbc:ID>${invoice.ref}</cbc:ID>
  <cbc:CopyIndicator>false</cbc:CopyIndicator>
  <cbc:UUID>${uuid}</cbc:UUID>
  <cbc:IssueDate>${issueDate}</cbc:IssueDate>
  <cbc:IssueTime>12:00:00</cbc:IssueTime>
  <cbc:InvoiceTypeCode>${invoice.invoiceTypeCode || 'SATIS'}</cbc:InvoiceTypeCode>
  <cbc:Note><![CDATA[${invoice.notes || 'İşbu fatura Atlas ERP UBL-TR 1.2 e-fatura motoru ile üretilmiştir.'}]]></cbc:Note>
  <cbc:DocumentCurrencyCode>TRY</cbc:DocumentCurrencyCode>
  <cbc:LineCountNumeric>${invoice.lines.length}</cbc:LineCountNumeric>

  <!-- ── 1. Satıcı (Supplier / Gönderici) ────────────────────────────────── -->
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyIdentification>
        <cbc:ID schemeID="VKN">${supplierVkn}</cbc:ID>
      </cac:PartyIdentification>
      <cac:PartyName>
        <cbc:Name><![CDATA[${supplierTitle}]]></cbc:Name>
      </cac:PartyName>
      <cac:PostalAddress>
        <cbc:CityName>${supplierCity}</cbc:CityName>
        <cac:Country>
          <cbc:Name>${supplierCountry}</cbc:Name>
        </cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cac:TaxScheme>
          <cbc:Name>${supplierTaxOffice}</cbc:Name>
        </cac:TaxScheme>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingSupplierParty>

  <!-- ── 2. Alıcı (Customer / Muhatap) ──────────────────────────────────── -->
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyIdentification>
        <cbc:ID schemeID="${customerVkn.length === 11 ? 'TCKN' : 'VKN'}">${customerVkn}</cbc:ID>
      </cac:PartyIdentification>
      <cac:PartyName>
        <cbc:Name><![CDATA[${customerTitle}]]></cbc:Name>
      </cac:PartyName>
      <cac:PostalAddress>
        <cbc:StreetName><![CDATA[${customerAddress}]]></cbc:StreetName>
        <cbc:CityName>${customerCity}</cbc:CityName>
        <cac:Country>
          <cbc:Name>Türkiye</cbc:Name>
        </cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cac:TaxScheme>
          <cbc:Name>${customerTaxOffice}</cbc:Name>
        </cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:Contact>
        <cbc:Telephone>${customer?.phone || ''}</cbc:Telephone>
        <cbc:ElectronicMail>${customer?.email || ''}</cbc:ElectronicMail>
      </cac:Contact>
    </cac:Party>
  </cac:AccountingCustomerParty>

  <!-- ── 3. Vergi Toplamları (TaxTotal) ─────────────────────────────────── -->
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="TRY">${taxAmount}</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="TRY">${untaxedAmount}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="TRY">${taxAmount}</cbc:TaxAmount>
      <cbc:Percent>20</cbc:Percent>
      <cac:TaxCategory>
        <cac:TaxScheme>
          <cbc:Name>Katma Değer Vergisi</cbc:Name>
          <cbc:TaxTypeCode>0015</cbc:TaxTypeCode>
        </cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>

  <!-- ── 4. Genel Toplamlar (MonetaryTotal) ─────────────────────────────── -->
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="TRY">${untaxedAmount}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="TRY">${untaxedAmount}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="TRY">${totalAmount}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="TRY">${totalAmount}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>

  <!-- ── 5. Fatura Kalemleri (InvoiceLines) ──────────────────────────────── -->
  ${linesXml}
</Invoice>`

    const filename = `${invoice.ref.replace(/[/\\?%*:|"<>]/g, '_')}_${uuid}.xml`

    return {
      xml,
      filename,
      invoice,
    }
  }
}

export const ublTrService = new UblTrService()
export default ublTrService
