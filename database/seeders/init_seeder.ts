import { BaseSeeder } from '@adonisjs/lucid/seeders'
import { DateTime } from 'luxon'
import User from '../../app/models/user.ts'
import Contact from '../../addons/contacts/models/contact.ts'
import ProductCategory from '../../addons/product/models/product_category.ts'
import ProductTemplate from '../../addons/product/models/product_template.ts'
import StockLocation from '../../addons/stock/models/stock_location.ts'
import StockMove from '../../addons/stock/models/stock_move.ts'
import SalesOrder from '../../addons/sales/models/sales_order.ts'
import SalesOrderLine from '../../addons/sales/models/sales_order_line.ts'
import PurchaseOrder from '../../addons/purchase/models/purchase_order.ts'
import PurchaseOrderLine from '../../addons/purchase/models/purchase_order_line.ts'

export default class extends BaseSeeder {
  async run() {
    // 0. Default Admin User
    const userCount = await User.query().count('* as total')
    if (Number(userCount[0].$extras.total) === 0) {
      await User.create({
        fullName: 'Admin User',
        email: 'admin@atlas.dev',
        password: 'password123',
      })
    }

    // 1. Stock Locations
    await StockLocation.firstOrCreate(
      { id: 1 },
      { id: 1, name: 'Ana Depo (Merkez)', code: 'WH-MAIN', type: 'internal' }
    )
    await StockLocation.firstOrCreate(
      { id: 2 },
      { id: 2, name: 'Müşteri Lokasyonu', code: 'CUSTOMER-OUT', type: 'customer' }
    )
    await StockLocation.firstOrCreate(
      { id: 3 },
      { id: 3, name: 'Tedarikçi Giriş', code: 'SUPPLIER-IN', type: 'supplier' }
    )

    // 2. Contacts (Customers & Partners)
    const contactCount = await Contact.query().count('* as total')
    if (Number(contactCount[0].$extras.total) === 0) {
      await Contact.createMany([
        {
          name: 'Mehmet Yılmaz',
          company: 'Atlas Teknoloji A.Ş.',
          type: 'company',
          email: 'mehmet@atlas.dev',
          phone: '+90 532 111 2233',
          city: 'İstanbul',
          address: 'Büyükdere Cad. No:192 Levent',
          website: 'https://atlas.dev',
          taxId: '1234567890',
          tags: 'Müşteri, VIP',
          notes: 'Atlas ana iş ortağı ve stratejik müşteri.',
          isCustomer: true,
          isSupplier: false,
        },
        {
          name: 'Ayşe Demir',
          company: 'Demir İnşaat Sanayi',
          type: 'company',
          email: 'ayse@demirinsaat.com',
          phone: '+90 535 222 3344',
          city: 'Ankara',
          address: 'Eskişehir Yolu 12. Km Çankaya',
          taxId: '9876543210',
          tags: 'Tedarikçi',
          notes: 'Şantiye ve donanım tedarikçisi.',
          isCustomer: false,
          isSupplier: true,
        },
        {
          name: 'Can Özkan',
          company: null,
          type: 'individual',
          email: 'can.ozkan@outlook.com',
          phone: '+90 541 333 4455',
          city: 'İzmir',
          address: 'Alsancak Mah. 1442 Sokak No:5',
          tags: 'Müşteri',
          isCustomer: true,
          isSupplier: false,
        },
      ])
    }

    // 3. Product Categories
    let cat1 = await ProductCategory.findBy('name', 'Endüstriyel Elektronik')
    if (!cat1) {
      cat1 = await ProductCategory.create({ name: 'Endüstriyel Elektronik', sequence: 10 })
    }
    let cat2 = await ProductCategory.findBy('name', 'Sensör & Otomasyon')
    if (!cat2) {
      cat2 = await ProductCategory.create({ name: 'Sensör & Otomasyon', sequence: 20 })
    }
    let cat3 = await ProductCategory.findBy('name', 'Yazılım & Lisans')
    if (!cat3) {
      cat3 = await ProductCategory.create({ name: 'Yazılım & Lisans', sequence: 30 })
    }

    // 4. Products & Initial Stock Moves
    const prodCount = await ProductTemplate.query().count('* as total')
    if (Number(prodCount[0].$extras.total) === 0) {
      const p1 = await ProductTemplate.create({
        name: 'Endüstriyel PLC Kontrol Kartı v2',
        internalRef: 'PLC-MOD-2026',
        categoryId: cat1.id,
        price: 24500,
        cost: 16000,
        barcode: '869012345601',
        description: '32 Giriş / 16 Çıkış Modbus TCP destekli endüstriyel kontrol ünitesi.',
        status: 'active',
        canBeSold: true,
        canBePurchased: true,
        type: 'storable',
      })

      const p2 = await ProductTemplate.create({
        name: 'Optik Lazer Mesafe Sensörü 50m',
        internalRef: 'SNS-OPT-050',
        categoryId: cat2.id,
        price: 8900,
        cost: 5200,
        barcode: '869012345602',
        description: 'IP67 korumalı, milimetrik hassasiyetli mesafe ve konum sensörü.',
        status: 'active',
        canBeSold: true,
        canBePurchased: true,
        type: 'storable',
      })

      const p3 = await ProductTemplate.create({
        name: 'Atlas SCADA Sunucu Lisansı',
        internalRef: 'SFT-SCD-001',
        categoryId: cat3.id,
        price: 45000,
        cost: 10000,
        barcode: '869012345603',
        description: 'Sınırsız tag ve 10 eşzamanlı istemci destekli SCADA lisansı.',
        status: 'active',
        canBeSold: true,
        canBePurchased: false,
        type: 'service',
      })

      // Initial Stock movements into Main Warehouse
      await StockMove.createMany([
        {
          reference: 'INIT-PLC-2026',
          productId: p1.id,
          productName: p1.name,
          sourceLocationId: 3,
          destinationLocationId: 1,
          quantity: 25,
          status: 'done',
          scheduledDate: DateTime.now(),
          doneDate: DateTime.now(),
        },
        {
          reference: 'INIT-SNS-050',
          productId: p2.id,
          productName: p2.name,
          sourceLocationId: 3,
          destinationLocationId: 1,
          quantity: 60,
          status: 'done',
          scheduledDate: DateTime.now(),
          doneDate: DateTime.now(),
        },
        {
          reference: 'INIT-SFT-001',
          productId: p3.id,
          productName: p3.name,
          sourceLocationId: 3,
          destinationLocationId: 1,
          quantity: 100,
          status: 'done',
          scheduledDate: DateTime.now(),
          doneDate: DateTime.now(),
        },
      ])

      // 5. Initial Demo Sales Order
      const mehmet = await Contact.findBy('name', 'Mehmet Yılmaz')
      if (mehmet) {
        const order = await SalesOrder.create({
          ref: 'SO-2026-0001',
          contactId: mehmet.id,
          orderDate: '2026-08-28',
          status: 'draft',
          totalAmount: 57900,
          notes: 'Test ortamı için örnek taslak sipariş.',
        })

        await SalesOrderLine.createMany([
          {
            salesOrderId: order.id,
            productId: p1.id,
            productName: p1.name,
            qty: 2,
            unitPrice: p1.price,
            subtotal: 2 * p1.price,
          },
          {
            salesOrderId: order.id,
            productId: p2.id,
            productName: p2.name,
            qty: 1,
            unitPrice: p2.price,
            subtotal: p2.price,
          },
        ])
      }

      // 6. Initial Demo Purchase Order
      const ayse = await Contact.findBy('name', 'Ayşe Demir')
      if (ayse) {
        const pOrder = await PurchaseOrder.create({
          ref: 'PO-2026-0001',
          supplierId: ayse.id,
          orderDate: '2026-08-28',
          status: 'draft',
          totalAmount: 32000,
          notes: 'İlk hammadde tedarik taslağı.',
        })

        await PurchaseOrderLine.create({
          purchaseOrderId: pOrder.id,
          productId: p1.id,
          productName: p1.name,
          qty: 2,
          unitPrice: p1.cost,
          subtotal: 2 * p1.cost,
        })
      }
    }
  }
}
