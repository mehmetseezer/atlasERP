/** Filo: araçlar, sürücüler, yakıt, bakım, sigorta ve muayene tarihleri, hasar ve ceza. */
import * as assets from '@atlas/addon-assets/contracts'
import * as fleet from '@atlas/addon-fleet/contracts'
import type { Demo } from '../demo.ts'
import { postBill } from '../trade.ts'
import { employees } from './hr.ts'

export async function fleetSetup(d: Demo): Promise<void> {
  const { w, partners } = d
  await w.at(-117, '09:00')
  await w.run(fleet.LoadDefaultServiceTypes, {})
  const model = async (brand: string, name: string, body: 'car' | 'van' | 'truck') => (await w.run(fleet.CreateVehicleModel, { brand, name, body, active: true })).id
  const [van, car, truck] = [await model('Örnek Oto', 'Panelvan 2.0', 'van'), await model('Örnek Oto', 'Sedan 1.5', 'car'), await model('Örnek Ağır Vasıta', 'Kamyon 12 ton', 'truck')]
  const assetId = (await w.ask(assets.ListAssets, {})).find((a) => a.code === 'SK-002')!.id
  const vehicle = async (plate: string, modelId: string, more: Partial<fleet.VehicleInput>) => {
    const v = await w.run(fleet.CreateVehicle, { plate, modelId, year: 2023, fuelType: 'diesel', usage: 'commercial', ownership: 'owned', managerId: w.user('depo'), ...more })
    if (v.status !== 'active') await w.act(fleet.ActivateVehicle, v)
    return v.id
  }
  const service = await vehicle('34 DMO 101', van, { assetId })
  const rented = await vehicle('34 DMO 202', car, { ownership: 'rented', lessorId: partners.servis, contractStart: w.day(-300), contractEnd: w.day(26), monthlyRent: '32000', fuelType: 'gasoline', usage: 'private' })
  const heavy = await vehicle('34 DMO 303', truck, { year: 2019 })

  const of = await employees(d)
  const veli = await w.run(fleet.CreateDriver, { name: 'Veli Doğan', employeeId: of('surucu'), userId: w.user('surucu'), phone: '+90 532 555 28 00', licenseClass: 'C', licenseValidTo: w.day(700), active: true })
  const emre = await w.run(fleet.CreateDriver, { name: 'Emre Yıldız', employeeId: of('temsilci'), userId: w.user('temsilci'), licenseClass: 'B', licenseValidTo: w.day(24), active: true })
  for (const [vehicleId, value] of [[service, 48200], [rented, 21350], [heavy, 187400]] as const) await w.run(fleet.CreateOdometerLog, { vehicleId, readOn: w.day(-117), value })
  await w.run(fleet.CreateAssignment, { vehicleId: service, driverId: veli.id, startsOn: w.day(-117), startKm: 48200 })
  await w.run(fleet.CreateAssignment, { vehicleId: rented, driverId: emre.id, startsOn: w.day(-117), startKm: 21350 })

  const paper = (vehicleId: string, type: 'inspection' | 'traffic_insurance' | 'casco', from: number, to: number, amount: string) => w.run(fleet.CreateCompliance, { vehicleId, type, validFrom: w.day(from), validTo: w.day(to), amount, ...(type === 'inspection' ? {} : { insurer: 'Örnek Sigorta', policyNo: `DEMO-${type === 'casco' ? 'K' : 'T'}-${Math.abs(from)}` }) })
  await paper(service, 'traffic_insurance', -353, 12, '9800')
  await paper(service, 'casco', -200, 165, '24500')
  await paper(service, 'inspection', -300, 65, '2300')
  await paper(rented, 'traffic_insurance', -120, 245, '8900')
  await paper(heavy, 'inspection', -369, -4, '3400')
  await paper(heavy, 'traffic_insurance', -330, 35, '16800')
}

export async function fleetLife(d: Demo): Promise<void> {
  const { w, partners } = d
  await w.at(-116, '09:00')
  const vehicles = new Map((await w.ask(fleet.ListVehicles, {})).map((v) => [v.plate.replace(/\s/g, ''), v.id]))
  const [van, car, truck] = ['34DMO101', '34DMO202', '34DMO303'].map((p) => vehicles.get(p)!) as [string, string, string]
  const drivers = await w.ask(fleet.ListDrivers, {})
  const fuel = async (vehicleId: string, offset: number, odometer: number, liters: string, price: number, receiptNo: string) => {
    await w.at(offset, '08:20')
    return w.run(fleet.CreateFuelLog, { vehicleId, fueledOn: w.day(offset), odometer, liters, amount: (Number(liters) * price).toFixed(2), fullTank: true, station: 'Petrol Yolu Tuzla', vendorId: partners.yakit, receiptNo }, 'depo')
  }
  await fuel(van, -108, 48780, '52', 52, 'YK-1001')
  await fuel(car, -101, 21980, '41', 50, 'YK-1002')
  await fuel(van, -92, 49390, '56', 53, 'YK-1003')
  await fuel(truck, -84, 188150, '190', 53, 'YK-1004')
  await w.at(-78, '09:00')
  const types = new Map((await w.ask(fleet.ListServiceTypes, {})).map((t) => [t.code, t.id]))
  const upkeep = await w.run(fleet.CreateService, { vehicleId: van, typeId: types.get('BAKIM')!, doneOn: w.day(-78), odometer: 49900, vendorId: partners.servis, cost: '8600', description: 'Yağ, filtreler ve fren kontrolü', nextDueKm: 53000 }, 'depo')
  const { billId } = await w.run(fleet.CreateFleetBill, { source: 'service', id: upkeep.id }, 'depo')
  await postBill(d, billId)
  await fuel(van, -74, 50020, '55', 54, 'YK-1005')
  await fuel(car, -66, 22720, '46', 51, 'YK-1006')
  await fuel(van, -55, 50640, '57', 54, 'YK-1007')
  // Tüketim beklenenin üstünde: rapor bu kaydı öne çıkarır
  await fuel(van, -37, 51080, '66', 55, 'YK-1008')
  await fuel(car, -31, 23510, '49', 52, 'YK-1009')
  await fuel(truck, -25, 188990, '215', 55, 'YK-1010')
  await fuel(van, -18, 51720, '58', 55, 'YK-1011')
  await fuel(van, -4, 52340, '57', 56, 'YK-1012')
  await w.at(-3, '13:00')
  const driver = (name: string) => drivers.find((x) => x.name === name)!.id
  await w.run(fleet.CreateIncident, { vehicleId: van, type: 'damage', occurredOn: w.day(-3), driverId: driver('Veli Doğan'), amount: '7400', location: 'Marmara Lojistik rampası', description: 'Arka kapı rampaya sürtmüş' }, 'depo')
  await w.run(fleet.CreateIncident, { vehicleId: car, type: 'fine', occurredOn: w.day(-3), driverId: driver('Emre Yıldız'), amount: '2168', referenceNo: 'DEMO-CEZA-88', dueOn: w.day(12), chargedToDriver: true, description: 'Hız sınırı aşımı' }, 'depo')
  await w.at(-2, '10:00')
  // Yakıt kartı ekstresinde plakası tanınmayan satır
  await w.run(fleet.CreateCardLine, { plate: '34 DMO 999', fueledOn: w.day(-5), liters: '44', amount: '2464', station: 'Petrol Yolu Kartal', cardNo: '**** 7781', receiptNo: 'YK-1013' }, 'depo')
  await w.at(0, '06:30')
  await w.run(fleet.RunFleetDaily, {})
}
