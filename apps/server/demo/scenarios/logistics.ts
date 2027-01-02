/** Nakliye: kendi araçla ve piyasadan araçla taşıma, nakliyeci teklifleri, belge süreleri, kâr ve faturalar. */
import * as finance from '@atlas/addon-finance/contracts'
import * as fleet from '@atlas/addon-fleet/contracts'
import * as logistics from '@atlas/addon-logistics/contracts'
import * as product from '@atlas/addon-product/contracts'
import * as stock from '@atlas/addon-stock/contracts'
import type { Demo } from '../demo.ts'
import type { CustomerKey } from '../setup/partners.ts'
import { demoTckn } from '../setup/identifiers.ts'
import { postBill, postInvoice, settle } from '../trade.ts'

const BY = 'nakliye'

export async function logisticsSetup({ w, partners }: Demo): Promise<void> {
  await w.at(-60, '09:30')
  const carrier = async (partnerId: string, input: Omit<logistics.CarrierInput, 'partnerId'>) => (await w.run(logistics.CreateCarrier, { partnerId, active: true, ...input }, BY)).id
  const vehicle = async (carrierId: string, plate: string, input: Partial<logistics.CarrierVehicleInput>) => (await w.run(logistics.CreateCarrierVehicle, { carrierId, plate, ownership: 'company', active: true, ...input }, BY)).id
  const driver = async (carrierId: string, name: string, phone: string, serial: number) => (await w.run(logistics.CreateCarrierDriver, { carrierId, name, phone, nationalId: demoTckn(serial), licenceClass: 'CE', active: true }, BY)).id
  const paper = (owner: Pick<logistics.DocumentInput, 'owner'> & Partial<logistics.DocumentInput>, type: logistics.DocumentType, to: number, documentNo = '') =>
    w.run(logistics.CreateDocument, { ...owner, type, documentNo, validFrom: w.day(to - 365), validTo: w.day(to), responsibleId: w.user(BY) }, BY)

  const korfez = await carrier(partners.nakliye, { name: 'Körfez Taşımacılık', kind: 'company', licence: 'K1', licenceNo: 'DEMO-K1-41', contactName: 'Serkan Bulut', phone: '+90 262 555 41 41', regions: 'Marmara, Ege' })
  const kadir = await carrier(partners.soforOrtak, { name: 'Kadir Uçar', kind: 'owner', licence: 'K1', licenceNo: 'DEMO-K1-16', phone: '+90 532 555 16 16', regions: 'Bursa, İzmir' })
  await paper({ owner: 'carrier', carrierId: korfez }, 'licence', 400, 'DEMO-K1-41')
  await paper({ owner: 'carrier', carrierId: kadir }, 'licence', 21, 'DEMO-K1-16')

  const tir = { owner: 'carrier_vehicle', carrierVehicleId: await vehicle(korfez, '41 DMO 410', { trailerPlate: '41 DMO 411', body: 'semi', capacityKg: 26000 }) } as const
  await paper(tir, 'inspection', 140)
  await paper(tir, 'traffic_insurance', 90)
  const own = { owner: 'carrier_vehicle', carrierVehicleId: await vehicle(kadir, '16 DMO 160', { ownership: 'own', ownerName: 'Kadir Uçar', body: 'truck', capacityKg: 9000 }) } as const
  await paper(own, 'inspection', -3)
  await paper(own, 'traffic_insurance', 45)
  const selim = { owner: 'carrier_driver', carrierDriverId: await driver(korfez, 'Selim Arı', '+90 533 555 41 42', 61) } as const
  await paper(selim, 'src', 500)
  await paper(selim, 'psychotechnic', 250)
  await driver(kadir, 'Kadir Uçar', '+90 532 555 16 16', 62)

  // Şirketin kendi belgeleri
  await paper({ owner: 'company' }, 'licence', 28, 'DEMO-L1-34')
  await paper({ owner: 'company' }, 'cargo_insurance', 120, 'DEMO-YUK-77')
}

export async function logisticsJobs(d: Demo): Promise<void> {
  const { w, partners, catalog } = d
  await w.at(-50, '09:00')
  const [carriers, carrierDrivers] = [await w.ask(logistics.ListCarriers, {}), await w.ask(logistics.ListCarrierDrivers, {})]
  const carrierOf = (name: string) => carriers.find((c) => c.name === name)!.id
  const selim = carrierDrivers.find((x) => x.name === 'Selim Arı')!.id
  const vehicles = await w.ask(fleet.ListVehicles, {})
  const van = vehicles.find((v) => v.plate.replace(/\s/g, '') === '34DMO101')!.id
  const veli = (await w.ask(fleet.ListDrivers, {})).find((x) => x.name === 'Veli Doğan')!.id
  const order = (customer: CustomerKey, from: string, to: string, cargo: string, saleAmount: string, load: number, more: Partial<logistics.OrderInput> = {}) =>
    w.run(logistics.CreateOrder, { customerId: partners[customer], ownerId: w.user(BY), loadPlace: from, loadOn: w.day(load), loadTime: '08:00', unloadPlace: to, unloadOn: w.day(load + 1), loadType: 'full', cargo, saleAmount, ...more }, BY)
  const plan = (o: logistics.OrderDto, input: Omit<logistics.PlanOrderInput, 'id' | 'version'>) => w.act(logistics.PlanOrder, o, input, BY)
  const expenses = async (tripId: string, lines: readonly logistics.TripLineInput[]) => {
    const t = await w.ask(logistics.GetTrip, { id: tripId })
    await w.run(logistics.UpdateTrip, { id: t.id, version: t.version, source: t.source, ...(t.vehicleId ? { vehicleId: t.vehicleId } : {}), ...(t.driverId ? { driverId: t.driverId } : {}), departsOn: t.departsOn, managerId: t.managerId, notes: t.notes, lines }, BY)
  }
  const depart = (tripId: string) => w.step(logistics.DepartTrip, logistics.GetTrip, tripId, {}, BY)
  const deliver = (id: string, deliveredTo: string) => w.step(logistics.DeliverOrder, logistics.GetOrder, id, { deliveredOn: w.day(w.time.nowOffset), deliveredTo }, BY)

  // Kendi aracımızla: teslim edildi, faturalandı ve tahsil edildi
  const own = await plan(await order('marmara', 'Gebze, Kocaeli', 'Nilüfer, Bursa', '6 palet yedek parça', '14500', -50, { weightKg: '1800', pallets: 6, body: 'van' }), { mode: 'own', vehicleId: van, driverId: veli })
  await expenses(own.tripId!, [{ kind: 'fuel', amount: '3200' }, { kind: 'toll', amount: '780' }, { kind: 'allowance', amount: '900' }])
  await depart(own.tripId!)
  await w.at(-49, '11:20')
  await deliver(own.id, 'Sibel Aras')
  const { invoiceId } = await w.step(logistics.InvoiceOrder, logistics.GetOrder, own.id, {}, BY)
  await settle(d, 'in', await postInvoice(d, invoiceId!))

  // Depoda bekleyen paletin günlük ücreti; ilk iki gün ücretsiz (ADR-0077)
  const settings = await w.ask(logistics.GetLogisticsSettings, {})
  await w.run(logistics.UpdateLogisticsSettings, { ...settings, storagePrice: '25', storageFreeDays: 2 })

  // Piyasadan araç: iki parsiyel yük tek seferde; nakliyecinin faturası geldi
  await w.at(-21, '10:00')
  const first = await plan(await order('delta', 'Tuzla, İstanbul', 'Kemalpaşa, İzmir', '18 palet kuru gıda', '32000', -20, { weightKg: '11500', pallets: 18, loadType: 'partial', body: 'semi', customerRef: 'DG-4471', stops: [{ kind: 'unload', place: 'Susurluk, Balıkesir', address: 'Organize Sanayi Bölgesi 2. Cadde 8', contact: 'Hale Koç, +90 266 555 10 10' }] }), { mode: 'carrier', carrierId: carrierOf('Körfez Taşımacılık'), purchaseAmount: '36000', plate: '41 DMO 410', carrierDriverId: selim })
  const second = await plan(await order('ege', 'Dudullu, İstanbul', 'Bornova, İzmir', '9 palet ofis ekipmanı', '17500', -20, { weightKg: '4200', pallets: 9, loadType: 'partial', body: 'semi' }), { mode: 'trip', tripId: first.tripId! })
  await w.at(-20, '08:40')
  await depart(first.tripId!)
  await w.at(-19, '10:15')
  await deliver(first.id, 'Depo görevlisi Nuri Ak')
  await w.at(-19, '14:05')
  await deliver(second.id, 'Barış Tekin')
  await w.at(-18, '09:30')
  // Alıcı geç boşalttı: bekleme hem müşteriye yansıtılır hem nakliyecinin faturasına eklenir
  await w.step(logistics.SaveOrderCharges, logistics.GetOrder, second.id, { charges: [{ kind: 'waiting', description: 'Boşaltmada 5 saat', amount: '2000' }, { kind: 'handling', amount: '900' }] }, BY)
  const waited = await w.ask(logistics.GetTrip, { id: first.tripId! })
  await w.run(logistics.UpdateTrip, { id: waited.id, version: waited.version, source: waited.source, carrierId: waited.carrierId!, purchaseAmount: waited.purchaseAmount!, ...(waited.carrierVehicleId ? { carrierVehicleId: waited.carrierVehicleId } : {}), ...(waited.carrierDriverId ? { carrierDriverId: waited.carrierDriverId } : {}), departsOn: waited.departsOn, managerId: waited.managerId, notes: waited.notes, lines: [{ kind: 'waiting', description: 'Boşaltmada 5 saat', amount: '1500', paidBy: 'carrier' }] }, BY)
  const { billId } = await w.step(logistics.CreateTripBill, logistics.GetTrip, first.tripId!, {}, BY)
  await postBill(d, billId)
  await postInvoice(d, (await w.step(logistics.InvoiceOrder, logistics.GetOrder, first.id, {}, BY)).invoiceId!)
  // İkinci iş teslim edildi ama faturası unutuldu: çalışma alanında görünür
  // Ofis ekipmanından biri ezik çıktı; bedelin çoğunu nakliyeci karşılayacak
  const claim = await w.run(logistics.CreateClaim, { orderId: second.id, kind: 'damaged', foundOn: w.day(-18), description: 'Bir çalışma masasının tablası ezik', claimAmount: '6500', liable: 'carrier', recoverAmount: '4500', ownerId: w.user(BY) }, BY)
  await w.act(logistics.AcceptClaim, claim, { agreedAmount: '5500' }, BY)

  // Müşterinin malı depomuza girdi, bir kısmı sonra çıktı: stokta sahibiyle durur, değerimize girmez (ADR-0074)
  await w.at(-12, '09:00')
  const goods = await w.run(product.CreateProduct, { code: 'DG-KOLI', name: 'Delta Gıda kuru gıda kolisi', type: 'stockable', uomCode: 'C62', categoryId: catalog.categories.TICARI, taxGroupId: (await w.ask(product.ListTaxGroups, {}))[0]!.id, canBeSold: false, canBePurchased: false })
  await w.run(product.ChangeLifecycle, { id: goods.id, version: goods.version, to: 'active' })
  const depot = (direction: logistics.OrderDepot, qty: string) => ({ depot: direction, warehouseId: catalog.warehouses.main, goods: [{ variantId: goods.variants[0]!.id, qty }] })
  const carry = { mode: 'carrier', carrierId: carrierOf('Körfez Taşımacılık'), plate: '41 DMO 410', carrierDriverId: selim } as const
  const coming = await plan(await order('delta', 'Gebze, Kocaeli', 'Tuzla, İstanbul', '480 koli kuru gıda, depomuza', '9500', -12, { weightKg: '9600', body: 'truck', ...depot('in', '480') }), { ...carry, purchaseAmount: '6500' })
  await depart(coming.tripId!)
  await w.at(-11, '10:30')
  await w.run(stock.ValidateTransfer, { id: coming.depotTransferId! }, 'depo')
  await deliver(coming.id, 'Merkez depo')
  await w.at(-6, '08:30')
  const leaving = await plan(await order('delta', 'Tuzla, İstanbul', 'Çorlu, Tekirdağ', '180 koli kuru gıda, depomuzdan', '8200', -6, { weightKg: '3600', body: 'truck', ...depot('out', '180') }), { ...carry, purchaseAmount: '5600' })
  await w.run(stock.ValidateTransfer, { id: leaving.depotTransferId! }, 'depo')
  await depart(leaving.tripId!)
  await w.at(-6, '16:10')
  await deliver(leaving.id, 'Market deposu')

  // Tehlikeli madde: U-ETDS bildirimi yazıldı, eksik belgeler seferde görünür (ADR-0079)
  await w.at(-5, '09:00')
  const paint = await plan(await order('anka', 'Dilovası, Kocaeli', 'Nilüfer, Bursa', '40 varil solvent bazlı boya', '16500', -5, { weightKg: '8000', body: 'truck', box: 'closed', unNo: '1263' }), { mode: 'carrier', carrierId: carrierOf('Körfez Taşımacılık'), purchaseAmount: '12000', plate: '41 DMO 410', carrierDriverId: selim })
  await depart(paint.tripId!)
  await w.step(logistics.RecordTripUetds, logistics.GetTrip, paint.tripId!, { number: 'DEMO-UETDS-1' }, BY)
  await w.at(-4, '12:20')
  await deliver(paint.id, 'Boya deposu')

  // Yolda: nakliyecinin faturası bekleniyor
  await w.at(-1, '09:00')
  const moving = await plan(await order('bilim', 'Osmangazi, Bursa', 'Çankaya, Ankara', 'Okul sıraları', '27500', -1, { stops: [{ kind: 'load', place: 'İnegöl, Bursa', contact: 'Mobilya atölyesi' }, { kind: 'unload', place: 'Sivrihisar, Eskişehir' }], weightKg: '6400', body: 'truck' }), { mode: 'carrier', carrierId: carrierOf('Körfez Taşımacılık'), purchaseAmount: '21000', plate: '41 DMO 412', carrierDriverId: selim })
  await depart(moving.tripId!)
  // Müşteri yükünü takip sayfasından izler; yük tehlikeli madde olmadığı için U-ETDS istenmez (ADR-0079)
  await w.run(logistics.OpenOrderTracking, { id: moving.id }, BY)
  await w.run(logistics.GiveTripAdvance, { id: moving.tripId!, amount: '5000', note: 'Yakıt için', accountId: `cashbox:${d.company.cashbox}` }, 'finans')
  // Nakliyeci faturayı kendisi kesti: taslak finansta, sefere bağlanmayı bekliyor
  const { partnerId } = await w.ask(logistics.GetCarrier, { id: carrierOf('Körfez Taşımacılık') })
  await w.run(finance.CreateVendorBill, { partnerId, invoiceDate: w.day(-1), supplierInvoiceNo: 'KRF2026000000412', lines: [{ description: 'Navlun, Bursa - Ankara', qty: '1', unitPrice: '21750', taxIds: [d.company.vat20], accountRole: 'service_cost' }] }, 'finans')

  // Tek iş, iki araç: mal bugün depomuza çekildi, yarın piyasa aracıyla üç noktaya gidecek (ADR-0076)
  await w.at(-1, '10:00')
  const job = await order('delta', 'Dudullu, İstanbul', 'Bornova, İzmir', '13 ton paletli kuru gıda', '35000', -1, { weightKg: '13000', pallets: 26, body: 'truck', box: 'closed', customerRef: 'DG-4502', unloadOn: w.day(2), stops: [{ kind: 'unload', place: 'Nilüfer, Bursa', contact: 'Kent Gıda, +90 224 555 20 20' }, { kind: 'unload', place: 'Efeler, Aydın' }] })
  const shipping = await w.act(logistics.SplitOrder, job, { mode: 'transfer', place: 'Tuzla depomuz', on: w.day(-1), departOn: w.day(1), warehouseId: catalog.warehouses.main, goods: [{ variantId: goods.variants[0]!.id, qty: '650' }] }, BY)
  const pulled = await plan((await w.ask(logistics.ListOrderLegs, { id: job.id }))[0]!, { ...carry, purchaseAmount: '2500' })
  await depart(pulled.tripId!)
  await w.at(-1, '16:30')
  await w.run(stock.ValidateTransfer, { id: pulled.depotTransferId! }, 'depo')
  await deliver(pulled.id, 'Merkez depo')
  await plan(shipping, { mode: 'carrier', carrierId: carrierOf('Körfez Taşımacılık'), purchaseAmount: '30000', plate: '41 DMO 415' })

  // Muayenesi dolan dış araç: sefer yola çıkamaz, belge yenilenmeli
  await w.at(0, '08:10')
  await plan(await order('anka', 'Nilüfer, Bursa', 'Buca, İzmir', 'Dekorasyon malzemesi', '19000', 0, { weightKg: '5200', body: 'truck' }), { mode: 'carrier', carrierId: carrierOf('Kadir Uçar'), purchaseAmount: '15500', plate: '16 DMO 160' })

  // Araç bekleyen işler; birine iki nakliyeci fiyat verdi
  const open = await order('delta', 'Tuzla, İstanbul', 'Seyhan, Adana', '24 palet içecek', '46000', 1, { weightKg: '22000', pallets: 24, body: 'semi', customerRef: 'DG-4498' })
  await w.run(logistics.CreateOffer, { orderId: open.id, carrierId: carrierOf('Körfez Taşımacılık'), amount: '38500', availableOn: w.day(1), notes: 'Dönüş yükü ararsa 2.000 TL düşecek' }, BY)
  await w.run(logistics.CreateOffer, { orderId: open.id, carrierId: carrierOf('Kadir Uçar'), amount: '41000', availableOn: w.day(2) }, BY)
  const daily = await order('marmara', 'Dilovası, Kocaeli', 'Çorlu, Tekirdağ', '4 kasa makine parçası', '11800', 2, { weightKg: '2600', body: 'pickup' })

  // Anlaşılan hat fiyatları ve her gün tekrarlanan iş: yeni işler hat fiyatıyla açılır (ADR-0078)
  const rate = (customer: CustomerKey, loadPlace: string, unloadPlace: string, basis: logistics.RateBasis, price: string, more: Partial<logistics.RateInput> = {}) => w.run(logistics.CreateRate, { customerId: partners[customer], loadPlace, unloadPlace, basis, price, validFrom: w.day(-30), ...more }, BY)
  await rate('marmara', 'Kocaeli', 'Tekirdağ', 'trip', '12400')
  await rate('delta', 'İstanbul', 'Adana', 'pallet', '1950', { body: 'semi' })
  await rate('delta', 'İstanbul', 'İzmir', 'ton', '2600')
  const schedule = await w.run(logistics.CreateSchedule, { name: 'Marmara, Çorlu günlük sevkiyatı', orderId: daily.id, mon: true, tue: true, wed: true, thu: true, fri: true, sat: true, sun: true, leadDays: 4, startsOn: w.day(3) }, BY)
  await w.run(logistics.OpenScheduledOrders, { id: schedule.id }, BY)

  // Yarın depomuzdan çıkacak yük: sevk emri depoda hazır bekliyor
  await plan(await order('delta', 'Tuzla, İstanbul', 'İzmit, Kocaeli', '120 koli kuru gıda, depomuzdan', '6900', 1, { weightKg: '2400', body: 'truck', ...depot('out', '120') }), { ...carry, purchaseAmount: '4700' })
}
