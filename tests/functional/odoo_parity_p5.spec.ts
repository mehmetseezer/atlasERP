import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import ProductTemplate from '../../addons/product/models/product_template.ts'
import landedCostService from '../../addons/stock/services/landed_cost_service.ts'
import stockService from '../../addons/stock/services/stock_service.ts'
import Contact from '../../addons/contacts/models/contact.ts'
import Invoice from '../../addons/invoicing/models/invoice.ts'
import invoicingService from '../../addons/invoicing/services/invoicing_service.ts'
import HrEmployee from '../../addons/hr/models/hr_employee.ts'
import HrPayslip from '../../addons/hr/models/hr_payslip.ts'
import generalLedgerService from '../../addons/invoicing/services/general_ledger_service.ts'
import AccountJournalItem from '../../addons/invoicing/models/account_journal_item.ts'

test.group(
  '🏛️ Odoo Functional Parity Phase 5 (Landed Costs, Dropshipping, Aged Balance & Payroll Accounting)',
  () => {
    test('P5.1: Stock Landed Costs accurately distributes additional freight/customs expenses into product unit costs', async ({
      assert,
    }) => {
      // 1. İki farklı hammadde oluştur (Başlangıç maliyetleri: 100 TL ve 200 TL)
      const productA = await ProductTemplate.create({
        name: `İthal Hammadde A ${Date.now()}`,
        type: 'storable',
        status: 'active',
        cost: 100,
        price: 150,
      })

      const productB = await ProductTemplate.create({
        name: `İthal Hammadde B ${Date.now()}`,
        type: 'storable',
        status: 'active',
        cost: 200,
        price: 300,
      })

      // 2. 1.000 TL Navlun (Freight) maliyetini miktar bazında (by_quantity) dağıt (10 adet A + 10 adet B = toplam 20 adet)
      // Ürün A: 10/20 * 1000 = 500 TL (Birim başına +50 TL -> Yeni maliyet: 150 TL)
      // Ürün B: 10/20 * 1000 = 500 TL (Birim başına +50 TL -> Yeni maliyet: 250 TL)
      const result = await landedCostService.applyLandedCost({
        reference: 'LC-TEST-001',
        additionalCost: 1000,
        costType: 'freight',
        splitMethod: 'by_quantity',
        items: [
          { productId: productA.id, quantity: 10 },
          { productId: productB.id, quantity: 10 },
        ],
      })

      assert.equal(result.totalAdditionalCost, 1000)
      assert.equal(result.allocations.length, 2)

      await productA.refresh()
      await productB.refresh()

      assert.equal(Number(productA.cost), 150)
      assert.equal(Number(productB.cost), 250)
    })

    test('P5.2: Dropshipping route fulfills customer orders directly from supplier without warehouse receipt', async ({
      assert,
    }) => {
      const product = await ProductTemplate.create({
        name: `Dropship Ürünü ${Date.now()}`,
        type: 'storable',
        status: 'active',
        price: 3500,
      })

      const sysLocs = await stockService.getSystemLocations()

      // Dropshipping transferi oluştur (Tedarikçi -> Müşteri)
      const move = await stockService.createDropshipTransfer({
        productId: product.id,
        productName: product.name,
        quantity: 3,
        orderRef: `SO-DS-${Date.now()}`,
      })

      assert.equal(move.sourceLocationId, sysLocs.supplier.id)
      assert.equal(move.destinationLocationId, sysLocs.customer.id)
      assert.equal(move.quantity, 3)
      assert.equal(move.status, 'done')
      assert.include(move.reference, 'WH/DS/')
    })

    test('P5.3: Invoicing Aged Partner Balance matrix calculates exact overdue buckets (Current, 1-30, 31-60, 61-90, 90+)', async ({
      assert,
    }) => {
      const customer = await Contact.create({
        name: `Yaşlandırma Test Müşterisi ${Date.now()}`,
        isCustomer: true,
        email: 'aged-test@atlas.test',
      })

      const asOf = DateTime.fromISO('2026-09-04T00:00:00')

      // Fatura 1: Vadesi henüz gelmemiş (10 gün sonra: 2026-09-14) -> 5.000 TL
      await Invoice.create({
        ref: `INV-AGED-CUR-${Date.now()}`,
        type: 'out_invoice',
        contactId: customer.id,
        invoiceDate: '2026-09-01',
        dueDate: '2026-09-14',
        status: 'posted',
        paymentState: 'not_paid',
        totalAmount: 5000,
        amountResidual: 5000,
        amountPaid: 0,
        untaxedAmount: 5000,
        taxAmount: 0,
      })

      // Fatura 2: Vadesi 45 gün önce geçmiş (2026-07-21) -> 12.000 TL (31-60 Gün Dilimi)
      await Invoice.create({
        ref: `INV-AGED-45D-${Date.now()}`,
        type: 'out_invoice',
        contactId: customer.id,
        invoiceDate: '2026-07-01',
        dueDate: '2026-07-21',
        status: 'posted',
        paymentState: 'not_paid',
        totalAmount: 12000,
        amountResidual: 12000,
        amountPaid: 0,
        untaxedAmount: 12000,
        taxAmount: 0,
      })

      const report = await invoicingService.calculateAgedBalance('out_invoice', asOf)

      const partnerRow = report.partners.find((p) => p.partnerId === customer.id)
      assert.isDefined(partnerRow)
      assert.equal(partnerRow!.buckets.current, 5000)
      assert.equal(partnerRow!.buckets.days31_60, 12000)
      assert.equal(partnerRow!.buckets.total, 17000)
    })

    test('P5.4: HR Payroll accounting automatically creates double-entry journal entry with zero balance diff', async ({
      assert,
    }) => {
      const employee = await HrEmployee.create({
        name: `Bordro Muhasebe Personeli ${Date.now()}`,
        jobTitle: 'Kıdemli Mimar',
        employmentType: 'full_time',
        status: 'active',
        hireDate: '2025-01-01',
      })

      // Bordro oluştur
      // Brüt: 30.000 TL, Net: 21.000 TL, Vergi: 4.500 TL, SGK İşçi: 4.500 TL, SGK İşveren: 6.000 TL
      // Toplam Gider: 36.000 TL
      const payslip = await HrPayslip.create({
        code: `PAY-TEST-${Date.now()}`,
        employeeId: employee.id,
        period: '2026-08',
        grossSalary: 30000,
        netSalary: 21000,
        sgkWorker: 4200,
        unemploymentWorker: 300,
        incomeTax: 4200,
        stampTax: 300,
        sgkEmployer: 5500,
        unemploymentEmployer: 500,
        totalCost: 36000,
        status: 'draft',
        paymentDate: '2026-08-31',
      })

      // Bordroyu Muhasebeleştir
      const entry = await generalLedgerService.createJournalFromPayslip(payslip.id)
      assert.isNotNull(entry)
      assert.equal(entry!.status, 'posted')

      const items = await AccountJournalItem.query().where('entryId', entry!.id)
      assert.isAbove(items.length, 1)

      const totalDebit = items.reduce((sum, i) => sum + Number(i.debit), 0)
      const totalCredit = items.reduce((sum, i) => sum + Number(i.credit), 0)

      // Çift taraflı muhasebe dengesi (Debit === Credit)
      assert.equal(totalDebit, totalCredit)
      assert.equal(totalDebit, 36000)

      await payslip.refresh()
      assert.equal(payslip.status, 'confirmed')
    })
  }
)
