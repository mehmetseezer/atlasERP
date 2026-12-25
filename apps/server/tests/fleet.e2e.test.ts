/** fleet modülü (Modül Kitapçığı fleet, MVP ve v1.1). Kabul kriterleri "kabul N" işaretiyle. */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const PASSWORD = 'Personel-Parola-1'
const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })
const dmy = (iso: string) => iso.split('-').reverse().join('.')

interface Doc {
  id: string
  version: number
  status: string
}
interface Vehicle extends Doc {
  plate: string
  driverId: string | null
  odometer: number | null
  totalKm: number | null
}
interface Fuel extends Doc {
  number: string
  consumption: string | null
  driverId: string | null
  billId: string
}
interface Line extends Doc {
  plate: string
  problem: string
  vehicleId: string | null
  fuelLogId: string | null
}
interface Report {
  columns: Array<{ label: string }>
  rows: Array<{ vehicleId: string | null; cells: string[] }>
  totals: string[]
}

describe('Filo', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let modelId: string
  let manager: string
  let driverUser: string
  let supplier: string
  let next = 0

  const run = <T = Doc>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`fleet.${name}.v1`, input, companyId, user)
  const ask = <T>(name: string, input: unknown = {}, user?: string) => harness.query<T>(`fleet.${name}.v1`, input, companyId, user)
  const cmd = <T = Doc>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const notices = (user: string, kind: string) => {
    const file = new Database(harness.dbFile, { readonly: true })
    const rows = file.prepare('SELECT title, link FROM core_notifications WHERE user_id = ? AND kind = ?').all(user, kind) as Array<{ title: string; link: string }>
    file.close()
    return rows
  }
  const vehicle = (over: Record<string, unknown> = {}) => run<Vehicle>('create-vehicle', { plate: `34 TST ${100 + ++next}`, modelId, fuelType: 'diesel', usage: 'private', ownership: 'owned', managerId: manager, ...over })
  const getVehicle = (id: string, user?: string) => ask<Vehicle>('get-vehicle', { id }, user)
  const driver = (over: Record<string, unknown> = {}) => run('create-driver', { name: `Sürücü ${++next}`, active: true, ...over })
  const assign = (vehicleId: string, driverId: string, startsOn: string, startKm: number, over: Record<string, unknown> = {}) => run('create-assignment', { vehicleId, driverId, startsOn, startKm, ...over })
  const fuel = (vehicleId: string, fueledOn: string, liters: string, odometer?: number, over: Record<string, unknown> = {}, user?: string) =>
    run<Fuel>('create-fuel-log', { vehicleId, fueledOn, liters, amount: '1200.00', fullTank: true, ...(odometer === undefined ? {} : { odometer }), ...over }, user)
  const read = (vehicleId: string, readOn: string, value: number, over: Record<string, unknown> = {}) => run<Doc & { totalKm: number }>('create-odometer-log', { vehicleId, readOn, value, ...over })
  const report = (kind: string, from = day(-60), to = day()) => ask<Report>('run-report', { kind, from, to })
  const rowOf = (r: Report, vehicleId: string) => {
    const row = r.rows.find((x) => x.vehicleId === vehicleId)!
    return Object.fromEntries(r.columns.map((c, i) => [c.label, row.cells[i]]))
  }
  const importCsv = (lines: string[], name = 'ekstre.csv') => web.upload('/fleet/card-lines/import', {}, { field: 'file', name, content: ['Plaka;Tarih;Miktar;Tutar;Km;Fiş no', ...lines].join('\n') })
  const lines = async (plate: string) => (await ask<Line[]>('list-card-lines')).filter((l) => l.plate === plate)
  const user = async (name: string, permissions: string[]) => {
    const role = await cmd('base.create-role.v1', { name: `Rol ${name}`, permissions })
    const created = await cmd('base.create-user.v1', { name, email: `${name}@acme.test`, password: PASSWORD })
    await cmd('base.set-user-roles.v1', { userId: created.id, roleIds: [role.id] })
    return created.id
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'finance', 'fleet'] })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    supplier = await withInvoiceAddress(harness, companyId, (await cmd('contacts.create-partner.v1', { kind: 'company', name: 'Akaryakıt GmbH', countryCode: 'DE', foreignTaxId: 'DE100000002', roles: ['supplier'] })).id)
    manager = await user('sorumlu', ['fleet.vehicle.read', 'fleet.vehicle.read-all'])
    driverUser = await user('surucu', ['workspace.read', 'vehicle.read', 'vehicle-model.read', 'fuel-log.read', 'fuel-log.create', 'compliance.read', 'report.read'].map((x) => `fleet.${x}`))
    modelId = (await run('create-vehicle-model', { brand: 'Ford', name: 'Focus', body: 'car', active: true })).id
    await run('load-default-service-types', {})
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('kabul 1: önceki okumadan küçük km girilemez; gösterge değişince toplam km sürer', async () => {
    const v = await vehicle()
    await read(v.id, day(-10), 1000)
    await expect(read(v.id, day(-5), 999)).rejects.toThrow()
    await expect(fuel(v.id, day(-5), '40', 900)).rejects.toThrow()
    // Geriye dönük kayıt sonraki okumayı aşamaz.
    await expect(read(v.id, day(-12), 1001)).rejects.toThrow()
    await expect(read(v.id, day(1), 2000)).rejects.toThrow()
    const log = await fuel(v.id, day(-4), '40', 1500)
    expect(await getVehicle(v.id)).toMatchObject({ odometer: 1500, totalKm: 1500 })
    expect(await read(v.id, day(-3), 20, { replaced: true })).toMatchObject({ totalKm: 1520 })
    expect(await getVehicle(v.id)).toMatchObject({ odometer: 20, totalKm: 1520 })
    // Yakıt kaydının okuması yakıt kaydından düzeltilir ve onunla silinir.
    const own = (await ask<Array<{ id: string; vehicleId: string; value: number }>>('list-odometer-logs')).find((r) => r.vehicleId === v.id && r.value === 1500)!
    await expect(run('delete-odometer-log', { id: own.id })).rejects.toThrow(/yakıt kaydından/)
    await run('delete-fuel-log', { id: log.id })
    expect(await getVehicle(v.id)).toMatchObject({ odometer: 20, totalKm: 1020 })
  })

  it('kabul 2: trafik sigortasının bitmesine 30 gün kala sorumluya ve sürücüye bir kez hatırlatma gider', async () => {
    const v = await vehicle()
    const d = await driver({ userId: driverUser })
    const a = await assign(v.id, d.id, day(-3), 0)
    const policy = await run<Doc & { validTo: string }>('create-compliance', { vehicleId: v.id, type: 'traffic_insurance', validFrom: day(-335), validTo: day(30) })
    await run('create-compliance', { vehicleId: v.id, type: 'casco', validFrom: day(-334), validTo: day(31) })
    await harness.runSchedule('fleet.daily')
    await harness.drainJobs()
    await run('run-daily', {})
    const link = `/fleet/compliances/${policy.id}`
    for (const to of [manager, driverUser]) {
      const mine = notices(to, 'fleet.compliance-expiring').filter((n) => n.title.startsWith(v.plate))
      expect(mine).toEqual([{ title: `${v.plate}: Trafik sigortası için 30 gün kaldı`, link }])
    }
    // Yenilenen poliçe eskisinin yerine geçer.
    await run('create-compliance', { vehicleId: v.id, type: 'traffic_insurance', validFrom: day() })
    const overview = await ask<{ compliance: Array<{ id: string }> }>('get-overview')
    expect(overview.compliance.map((c) => c.id)).not.toContain(policy.id)
    await run('delete-assignment', { id: a.id })
    await run('delete-driver', { id: d.id })
  })

  it('kabul 3: 600 km\'de 42 litre tüketen aracın ortalaması 7,0 L/100 km\'dir; sapma bildirilir', async () => {
    const v = await vehicle()
    expect((await fuel(v.id, day(-20), '35', 10_000)).consumption).toBeNull()
    expect((await fuel(v.id, day(-10), '42', 10_600)).consumption).toBe('7.00')
    const high = await fuel(v.id, day(-2), '60', 11_200)
    expect(high.consumption).toBe('10.00')
    expect(notices(manager, 'fleet.fuel-abnormal').map((n) => n.link)).toEqual([`/fleet/fuel-logs/${high.id}`])
    expect(rowOf(await report('consumption', day(-5)), v.id)).toMatchObject({ 'Ortalama (100 km)': '10.00', 'Önceki ortalama': '7.00', 'Sapma (%)': '43' })
  })

  it('kabul 4: ekstredeki plaka eşleşmezse satır bekleyen listede kalır; eşleşen satır yakıt kaydı olur', async () => {
    const v = await vehicle({ plate: '06 EKS 01' })
    expect(v.plate).toBe('06EKS01')
    const csv = [`06 eks 01;${dmy(day(-3))};40,00;1.800,50;500;F1`, `06 YOK 99;${dmy(day(-3))};30,00;1.350,00;;F2`, `06 EKS 01;${dmy(day(-1))};10,00;450,00;400;F3`]
    const first = await importCsv(csv)
    expect(first.status, first.text.slice(0, 500)).toBe(200)
    expect(first.text).toContain('1 yakıt kaydı açıldı, 2 satır eşleştirme bekliyor, 0 satır')
    expect(await lines('06YOK99')).toMatchObject([{ status: 'pending', vehicleId: null, fuelLogId: null, problem: expect.stringContaining('eşleşmiyor') }])
    const own = await lines('06EKS01')
    expect(own.map((l) => l.status).sort()).toEqual(['pending', 'posted'])
    expect(own.find((l) => l.status === 'pending')!.problem).toContain('küçük olamaz')
    // Aynı dosya yeniden yüklenince satırlar çoğalmaz.
    expect((await importCsv(csv)).text).toContain('0 yakıt kaydı açıldı, 0 satır eşleştirme bekliyor, 3 satır')
    // Bozuk satır varsa hiçbiri yazılmaz.
    const bad = await importCsv([`06 EKS 01;${dmy(day())};5,00;100,00;;F4`, '06 EKS 01;dün;5,00;100,00;;F5'])
    expect(bad.status).toBe(422)
    expect(await lines('06EKS01')).toHaveLength(2)
    // Bekleyen satır elle araca bağlanır; açılan kayıt silinirse satır yeniden bekler.
    const [waiting] = await lines('06YOK99')
    const posted = await run<Line>('post-card-line', { id: waiting!.id, version: waiting!.version, vehicleId: v.id })
    expect(posted).toMatchObject({ status: 'posted', problem: '', vehicleId: v.id })
    expect(await ask<Fuel>('get-fuel-log', { id: posted.fuelLogId! })).toMatchObject({ vehicleId: v.id, amount: '1350.00' })
    await run('delete-fuel-log', { id: posted.fuelLogId! })
    expect(await lines('06YOK99')).toMatchObject([{ status: 'pending', fuelLogId: null }])
  })

  it('araç aynı anda tek sürücüdedir; yeni atama öncekini kapatır, sürücülü araç satılamaz', async () => {
    const v = await vehicle()
    const [first, second] = [await driver(), await driver()]
    const a = await assign(v.id, first.id, day(-10), 100)
    await expect(assign(v.id, second.id, day(-11), 100)).rejects.toThrow()
    const b = await assign(v.id, second.id, day(-4), 400)
    expect(await ask('get-assignment', { id: a.id })).toMatchObject({ endsOn: day(-4), endKm: 400 })
    expect(await getVehicle(v.id)).toMatchObject({ driverId: second.id, odometer: 400 })
    expect((await fuel(v.id, day(-6), '10', 300)).driverId).toBe(first.id)
    const drivers = await report('drivers')
    const km = (name: string) => drivers.rows.find((r) => r.cells[0] === name)!.cells[2]
    const names = new Map((await ask<Array<{ id: string; name: string }>>('list-drivers')).map((d) => [d.id, d.name]))
    expect([km(names.get(first.id)!), km(names.get(second.id)!)]).toEqual(['300', '0'])
    await run('deactivate-vehicle', { id: v.id, version: (await getVehicle(v.id)).version })
    const sell = async () => run('sell-vehicle', { id: v.id, version: (await getVehicle(v.id)).version, soldOn: day() })
    await expect(sell()).rejects.toThrow(/sürücü ataması/)
    await run('update-assignment', { ...(await ask<Record<string, unknown>>('get-assignment', { id: b.id }).then((x) => ({ id: x.id, version: x.version }))), vehicleId: v.id, driverId: second.id, startsOn: day(-4), startKm: 400, endsOn: day(-1), endKm: 500 })
    expect(await getVehicle(v.id)).toMatchObject({ driverId: null, odometer: 500 })
    expect(await sell()).toMatchObject({ status: 'sold' })
    await expect(fuel(v.id, day(), '10')).rejects.toThrow()
  })

  it('sürücü yalnızca kendi aracını görür ve ona yakıt girer', async () => {
    const [mine, other] = [await vehicle(), await vehicle()]
    const d = await driver({ userId: driverUser })
    await assign(mine.id, d.id, day(-2), 0)
    expect((await ask<Vehicle[]>('list-vehicles', {}, driverUser)).map((v) => v.id)).toEqual([mine.id])
    await expect(getVehicle(other.id, driverUser)).rejects.toThrow()
    expect(await fuel(mine.id, day(), '20', 200, {}, driverUser)).toMatchObject({ driverId: d.id })
    await expect(fuel(other.id, day(), '20', 200, {}, driverUser)).rejects.toThrow()
    expect((await ask<Report>('run-report', { kind: 'cost', from: day(-60), to: day() }, driverUser)).rows.map((r) => r.vehicleId)).toEqual([mine.id])
    expect(await ask('get-vehicle-by-plate', { plate: other.plate }, driverUser)).toBeNull()
  })

  it('servis aralığı türden gelir, zamanı gelince sorumluya bir kez bildirilir', async () => {
    const v = await vehicle()
    const type = await run('create-service-type', { code: 'YAG', name: 'Yağ değişimi', intervalKm: 10_000, intervalMonths: 12, active: true })
    const s = await run<Doc & { nextDueKm: number; nextDueOn: string }>('create-service', { vehicleId: v.id, typeId: type.id, doneOn: day(-30), odometer: 5000, cost: '3000' })
    expect(s).toMatchObject({ nextDueKm: 15_000 })
    expect(s.nextDueOn > day(300)).toBe(true)
    await run('run-daily', {})
    const mine = () => notices(manager, 'fleet.service-due').filter((n) => n.link.endsWith(s.id))
    expect(mine()).toEqual([])
    await read(v.id, day(-1), 14_100)
    await run('run-daily', {})
    await run('run-daily', {})
    expect(mine()).toHaveLength(1)
  })

  it('yakıt kaydından satıcı faturası taslağı açılır; faturalı kaydın tutarı değişmez', async () => {
    const v = await vehicle()
    const log = await fuel(v.id, day(-1), '40', undefined, { vendorId: supplier })
    const page = await web.get(`/fleet/fuel-logs/${log.id}`)
    expect(page.text).toContain('Satıcı faturası taslağı')
    const made = await web.post(`/fleet/fuel-logs/${log.id}/bill`)
    expect(made.status, made.text.slice(0, 800)).toBe(303)
    const billed = await ask<Fuel>('get-fuel-log', { id: log.id })
    const bill = await harness.query<{ status: string; partnerId: string; totals: { total: string }; lines: Array<{ unitPrice: string }> }>('finance.get-vendor-bill.v1', { id: billed.billId }, companyId)
    expect(bill).toMatchObject({ status: 'draft', partnerId: supplier, totals: { total: '1200.00' } })
    expect(Number(bill.lines[0]!.unitPrice)).toBe(1000)
    await expect(run('create-bill', { source: 'fuel-log', id: log.id })).rejects.toThrow(/zaten var/)
    await expect(run('delete-fuel-log', { id: log.id })).rejects.toThrow(/satıcı faturası/)
    await expect(run('update-fuel-log', { id: log.id, version: billed.version, vehicleId: v.id, fueledOn: day(-1), liters: '40', amount: '1300', fullTank: true, vendorId: supplier })).rejects.toThrow(/satıcı faturası/)
    const bare = await fuel(v.id, day(), '5')
    await expect(run('create-bill', { source: 'fuel-log', id: bare.id })).rejects.toThrow(/tedarikçi/)
  })

  it('maliyet raporu yakıt, servis, sigorta ve sürücüye yansıtılmayan cezayı toplar', async () => {
    const v = await vehicle()
    const d = await driver()
    const [type] = await ask<Doc[]>('list-service-types')
    await read(v.id, day(-20), 1000)
    await fuel(v.id, day(-10), '40', 1500)
    await run('create-service', { vehicleId: v.id, typeId: type!.id, doneOn: day(-5), odometer: 2000, cost: '800' })
    await run('create-compliance', { vehicleId: v.id, type: 'casco', validFrom: day(-4), amount: '2000' })
    const fine = { vehicleId: v.id, type: 'fine', occurredOn: day(-3), amount: '500' }
    await run('create-incident', { ...fine, chargedToDriver: false })
    await expect(run('create-incident', { ...fine, chargedToDriver: true })).rejects.toThrow()
    await run('create-incident', { ...fine, driverId: d.id, chargedToDriver: true })
    expect(rowOf(await report('cost'), v.id)).toMatchObject({ Km: '1000', Yakıt: '1200.00', Servis: '800.00', 'Sigorta, vergi, muayene': '2000.00', 'Hasar ve ceza': '500.00', Toplam: '4500.00', 'Km başı': '4.50' })
  })

  it('ekranlar açılır; kurulu olmayan modülün alanı görünmez', async () => {
    const v = await vehicle({ departmentId: undefined })
    const log = await fuel(v.id, day(), '5')
    for (const path of ['/workspace', '/settings', '/vehicles/new', `/vehicles/${v.id}`, `/fuel-logs/${log.id}`, `/fuel-logs/${log.id}/delete`, '/drivers', '/drivers/new', '/assignments/new', '/services/new', '/incidents/new', '/compliances/new', '/compliances/calendar', '/card-lines', '/card-lines/import', '/card-lines/import/template', '/vehicles/export', '/fuel-logs/export', '/services/export', ...['cost', 'consumption', 'compliance', 'drivers'].flatMap((k) => [`/reports?kind=${k}`, `/reports/export?kind=${k}`])]) {
      const page = await web.get(`/fleet${path}`)
      expect(page.status, `${path}: ${page.text.slice(0, 300)}`).toBe(200)
    }
    expect((await web.get('/fleet/vehicles/new')).text).not.toContain('name="departmentId"')
    expect((await web.post('/fleet/daily')).status).toBe(303)
    const settings = await ask<Record<string, unknown>>('get-settings')
    await expect(run('update-settings', { ...settings, reminderDays: '30;15' })).rejects.toThrow()
  })
})
