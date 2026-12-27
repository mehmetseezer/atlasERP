// i18n:off — örnek belge
/** Test entegratörünün gelen kutusu: bir temel, bir ticari fatura ve bir irsaliye. ETTN'ler sabittir; bir kez alınır. */
import { ratio } from '@atlas/kernel'
import { localDate } from '@atlas/sdk'
import type { IncomingDocument } from '../../contracts/index.ts'
import { buildDespatchXml } from '../../domain/despatch.ts'
import type { InvoiceProfile } from '../../domain/document.ts'
import type { UblParty } from '../../domain/ubl-party.ts'
import { buildInvoiceXml, type UblTax } from '../../domain/ubl.ts'

const party = (name: string, taxId: string, email: string): UblParty => ({
  taxId,
  name,
  taxOffice: 'Kadıköy',
  street: 'Örnek Mah. Deneme Cad. No 7',
  district: 'Kadıköy',
  city: 'İstanbul',
  postalCode: '34710',
  country: { code: 'TR', name: 'Türkiye' },
  phone: '',
  email,
  website: '',
  mersisNo: '',
})
const supplier = party('Örnek Tedarik Sanayi A.Ş.', '1234567808', 'fatura@ornek.invalid')
const customer = party('Test Alıcısı A.Ş.', '9876543217', '')
const vat = (base: string, amount: string): UblTax => ({ type: 'vat', code: '0015', rate: ratio(1, 5), base, amount })

function invoice(no: number, profile: InvoiceProfile, date: string): string {
  return buildInvoiceXml({
    profile,
    type: 'SATIS',
    number: `ORN202600000000${no}`,
    uuid: `7e57d0c0-0000-4000-8000-00000000000${no}`,
    issueDate: date,
    issueTime: '10:15:00',
    dueDate: date,
    currency: 'TRY',
    rate: '1',
    notes: ['Test entegratörünün örnek belgesidir.'],
    supplier,
    customer,
    dispatches: [],
    lines: [
      { name: 'Çelik vida M6', code: 'ORN-VIDA-M6', qty: '200', uomCode: 'C62', unitPrice: '2.5', discountRate: '10', discount: '50.00', net: '450.00', taxes: [vat('450.00', '90.00')] },
      { name: 'Nakliye bedeli', code: '', qty: '1', uomCode: 'C62', unitPrice: '150', discountRate: '0', discount: '0.00', net: '150.00', taxes: [vat('150.00', '30.00')] },
    ],
    taxes: [vat('600.00', '120.00')],
    totals: { net: '600.00', discount: '50.00', total: '720.00', payable: '720.00' },
  }).replace(/<cbc:LineCountNumeric>\d+<\/cbc:LineCountNumeric>/, `$&<cac:OrderReference><cbc:ID>ORN-SIP-${no}</cbc:ID><cbc:IssueDate>${date}</cbc:IssueDate></cac:OrderReference>`)
}
const despatch = (date: string) =>
  buildDespatchXml({
    number: 'ORI2026000000001',
    uuid: '7e57d0c0-0000-4000-8000-000000000003',
    issueDate: date,
    issueTime: '09:30:00',
    despatchDate: date,
    despatchTime: '09:30:00',
    notes: ['Test entegratörünün örnek belgesidir.'],
    supplier,
    customer,
    deliveryAddress: '',
    plate: '34TST034',
    trailer: '',
    driver: { name: 'Örnek Sürücü', nationalId: '11111111110' },
    carrier: { name: '', taxId: '' },
    lines: [{ name: 'Çelik vida M6', code: 'ORN-VIDA-M6', qty: '200', uomCode: 'C62' }],
  })

export function sampleInbox(): IncomingDocument[] {
  const now = new Date()
  const date = localDate(now)
  const receivedAt = now.toISOString()
  return [invoice(1, 'TEMELFATURA', date), invoice(2, 'TICARIFATURA', date), despatch(date)].map((xml, i) => ({ ref: `gelen:${i + 1}`, xml, receivedAt }))
}
