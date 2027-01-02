/** İK: kadro, izin, masraf, zimmet, belge ve vardiya. Personel, demonun kullanıcı hesaplarına bağlıdır. */
import * as hr from '@atlas/addon-hr/contracts'
import type { Demo } from '../demo.ts'
import { demoIban, demoTckn } from '../setup/identifiers.ts'

type Department = 'YNT' | 'STS' | 'URT' | 'DPO' | 'MGZ' | 'IDR'
interface Person {
  readonly key: string
  readonly first: string
  readonly last: string
  readonly department: Department
  readonly position: string
  readonly hired: string
  /** Aylık brüt; boşsa asgari ücret */
  readonly wage?: number
  readonly gender: 'female' | 'male'
}

/** `key` kullanıcı kısa adıyla aynıysa hesabına bağlanır. */
export const PEOPLE: readonly Person[] = [
  { key: 'yonetici', first: 'Deniz', last: 'Arslan', department: 'YNT', position: 'GMD', hired: '2018-03-01', wage: 148000, gender: 'female' },
  { key: 'satis', first: 'Selin', last: 'Kaya', department: 'STS', position: 'SYN', hired: '2020-05-11', wage: 89500, gender: 'female' },
  { key: 'temsilci', first: 'Emre', last: 'Yıldız', department: 'STS', position: 'STM', hired: '2022-02-14', wage: 54500, gender: 'male' },
  { key: 'satinalma', first: 'Burak', last: 'Şahin', department: 'IDR', position: 'UZM', hired: '2021-09-06', wage: 59000, gender: 'male' },
  { key: 'depo', first: 'Hasan', last: 'Demir', department: 'DPO', position: 'DSR', hired: '2019-11-04', wage: 49000, gender: 'male' },
  { key: 'uretim', first: 'Ayşe', last: 'Çelik', department: 'URT', position: 'UZM', hired: '2020-01-13', wage: 70500, gender: 'female' },
  { key: 'operator', first: 'Murat', last: 'Koç', department: 'URT', position: 'OPR', hired: '2021-04-05', wage: 41500, gender: 'male' },
  { key: 'bakim', first: 'Kemal', last: 'Aydın', department: 'URT', position: 'UZM', hired: '2019-06-17', wage: 63000, gender: 'male' },
  { key: 'teknisyen', first: 'Orhan', last: 'Polat', department: 'URT', position: 'TKN', hired: '2022-08-01', wage: 45000, gender: 'male' },
  { key: 'kalite', first: 'Zeynep', last: 'Acar', department: 'URT', position: 'UZM', hired: '2021-03-22', wage: 61000, gender: 'female' },
  { key: 'finans', first: 'Elif', last: 'Öztürk', department: 'IDR', position: 'UZM', hired: '2020-10-05', wage: 65500, gender: 'female' },
  { key: 'muhasebe', first: 'Gökhan', last: 'Er', department: 'IDR', position: 'UZM', hired: '2019-02-18', wage: 68000, gender: 'male' },
  { key: 'ik', first: 'Derya', last: 'Aksoy', department: 'IDR', position: 'UZM', hired: '2021-07-12', wage: 62500, gender: 'female' },
  { key: 'proje', first: 'Can', last: 'Yalçın', department: 'STS', position: 'UZM', hired: '2022-05-09', wage: 73000, gender: 'male' },
  { key: 'destek', first: 'Merve', last: 'Tunç', department: 'STS', position: 'UZM', hired: '2023-01-09', wage: 46500, gender: 'female' },
  { key: 'destek2', first: 'Onur', last: 'Kılıç', department: 'STS', position: 'UZM', hired: '2024-03-04', wage: 41000, gender: 'male' },
  { key: 'magaza', first: 'Tolga', last: 'Uçar', department: 'MGZ', position: 'MGM', hired: '2022-10-03', wage: 57500, gender: 'male' },
  { key: 'kasiyer', first: 'Buse', last: 'Kara', department: 'MGZ', position: 'KSY', hired: '2024-06-10', gender: 'female' },
  { key: 'surucu', first: 'Veli', last: 'Doğan', department: 'DPO', position: 'SFR', hired: '2021-01-11', wage: 39000, gender: 'male' },
  { key: 'usta', first: 'Sibel', last: 'Arı', department: 'URT', position: 'OPR', hired: '2022-03-07', wage: 37500, gender: 'female' },
  { key: 'usta2', first: 'İsmail', last: 'Taş', department: 'URT', position: 'OPR', hired: '2023-09-18', gender: 'male' },
  { key: 'ayrilan', first: 'Kadir', last: 'Sönmez', department: 'URT', position: 'OPR', hired: '2022-06-06', wage: 38500, gender: 'male' },
]

export const employees = async ({ w }: Demo): Promise<(key: string) => string> => {
  const all = await w.ask(hr.ListEmployees, {})
  return (key) => {
    const p = PEOPLE.find((x) => x.key === key)
    const found = all.find((e) => e.firstName === p?.first && e.lastName === p?.last)
    if (!found) throw new Error(`demo personeli yok: ${key}`)
    return found.id
  }
}

export async function hrSetup(d: Demo): Promise<void> {
  const { w } = d
  await w.at(-122, '07:30')
  for (const load of [hr.LoadDefaultLeaveTypes, hr.LoadDefaultHolidays, hr.LoadDefaultShifts, hr.LoadDefaultDocumentTypes, hr.LoadDefaultExpenseCategories, hr.LoadDefaultTerminationCodes]) await w.run(load, {})
  const settings = await w.ask(hr.GetHrSettings, {})
  await w.run(hr.UpdateHrSettings, { version: settings.version, saturdayWorkday: false, sundayWorkday: false, allowAdvance: true, probationMonths: 2, expensePaymentDays: 7, accrualFrom: w.day(-122), sgkTrackingFrom: w.day(-122), responsibleUserId: w.user('ik') })

  const departments = {} as Record<Department, string>
  for (const [code, name, costCenter] of [['YNT', 'Yönetim', 'YNT'], ['STS', 'Satış ve müşteri hizmetleri', 'STS'], ['URT', 'Üretim', 'URT'], ['DPO', 'Depo ve sevkiyat', 'URT'], ['MGZ', 'Mağaza', 'STS'], ['IDR', 'İdari ve mali işler', 'YNT']] as const)
    departments[code] = (await w.run(hr.CreateDepartment, { code, name, costCenter, isActive: true, ...(code === 'YNT' ? {} : { parentId: departments.YNT }) })).id
  const positions: Record<string, string> = {}
  for (const [code, name, headcount] of [['GMD', 'Genel müdür', 1], ['SYN', 'Satış yöneticisi', 1], ['STM', 'Satış temsilcisi', 2], ['UZM', 'Uzman', 10], ['DSR', 'Depo sorumlusu', 1], ['OPR', 'Üretim operatörü', 5], ['TKN', 'Bakım teknisyeni', 1], ['MGM', 'Mağaza müdürü', 1], ['KSY', 'Kasiyer', 2], ['SFR', 'Sürücü', 1]] as const)
    positions[code] = (await w.run(hr.CreatePosition, { code, name, headcount, isActive: true })).id

  const ids: Record<string, string> = {}
  for (const [index, p] of PEOPLE.entries()) {
    const employee = await w.run(hr.CreateEmployee, {
      firstName: p.first, lastName: p.last, gender: p.gender, birthDate: `${1978 + (index * 7) % 22}-0${1 + (index % 9)}-1${index % 9}`, maritalStatus: index % 3 ? 'married' : 'single', childrenCount: index % 3,
      email: `${p.key}@demo.test`, phone: `+90 532 555 ${String(10 + index)} 00`, address: 'İstanbul', emergencyName: 'Yakını', emergencyPhone: '+90 532 555 99 99', ...(w.users[p.key] ? { userId: w.users[p.key]! } : {}),
    })
    ids[p.key] = employee.id
    await w.run(hr.UpdateEmployeeIdentity, { employeeId: employee.id, version: 0, nationalId: demoTckn(200 + index), iban: demoIban(200 + index) })
    const managerId = p.department === 'YNT' ? undefined : p.department === 'URT' && p.key !== 'uretim' ? ids.uretim : p.key === 'kasiyer' ? ids.magaza : p.key === 'surucu' ? ids.depo : p.key === 'temsilci' ? ids.satis : ids.yonetici
    const job = await w.run(hr.CreateEmployment, { employeeId: employee.id, startDate: p.hired, departmentId: departments[p.department], positionId: positions[p.position]!, contractType: 'indefinite', workType: 'full', sgkWorkplace: 'DEMO-01', sgkNo: `34${String(100000 + index)}`, ...(managerId ? { managerId } : {}) })
    await w.act(hr.StartEmployment, job)
  }
  const annual = (await w.ask(hr.ListLeaveTypes, {})).find((t) => t.code === 'YILLIK')!.id
  for (const [index, p] of PEOPLE.entries()) await w.run(hr.CreateLeaveEntitlement, { employeeId: ids[p.key]!, typeId: annual, grantedOn: w.day(-122), days: String(6 + (index * 5) % 13), source: 'carryover', notes: 'Önceki yıldan devir' })
}

/** Belge, zimmet ve vardiya */
export async function staffRecords(d: Demo): Promise<void> {
  const { w } = d
  await w.at(-120, '09:00')
  const of = await employees(d)
  const types = new Map((await w.ask(hr.ListDocumentTypes, {})).map((t) => [t.code, t.id]))
  const document = (key: string, type: string, issued: number, valid?: number) => w.run(hr.CreateEmployeeDocument, { employeeId: of(key), typeId: types.get(type)!, issuedOn: w.day(issued), ...(valid === undefined ? {} : { validUntil: w.day(valid) }), responsibleUserId: w.user('ik') }, 'ik')
  for (const p of PEOPLE) for (const type of ['KIMLIK', 'SOZLESME', 'SGK-GIRIS']) if (!(p.key === 'kasiyer' && type === 'KIMLIK')) await document(p.key, type, -400)
  for (const key of ['operator', 'usta', 'usta2', 'teknisyen', 'bakim', 'depo']) await document(key, 'SAGLIK', -340, key === 'operator' ? 12 : 330)
  const driver = (await w.ask(hr.ListPositions, {})).find((p) => p.code === 'SFR')!.id
  for (const type of ['EHLIYET', 'SRC', 'PSIKOTEKNIK']) await w.run(hr.CreateDocumentRequirement, { typeId: types.get(type)!, positionId: driver }, 'ik')
  await document('surucu', 'EHLIYET', -1500, 700)
  await document('surucu', 'SRC', -1100, -4)

  const issue = async (key: string, item: string, category: 'computer' | 'phone' | 'tool' | 'clothing' | 'vehicle', issued: number, serialNo?: string) => {
    const draft = await w.run(hr.CreateAssetIssue, { employeeId: of(key), item, category, issuedOn: w.day(issued), issuedByUserId: w.user('ik'), issueCondition: 'Yeni', ...(serialNo ? { serialNo } : {}) }, 'ik')
    return w.act(hr.IssueAssetIssue, draft, {}, 'ik')
  }
  await issue('temsilci', 'Dizüstü bilgisayar', 'computer', -120, 'NB-0418')
  await issue('proje', 'Dizüstü bilgisayar', 'computer', -120, 'NB-0421')
  await issue('surucu', 'Cep telefonu', 'phone', -120, 'TL-0077')
  await issue('teknisyen', 'El aletleri çantası', 'tool', -120)
  const shoes = await issue('ayrilan', 'Koruyucu ayakkabı ve eldiven', 'clothing', -120)

  await w.at(-36, '16:00')
  await w.act(hr.ReturnAssetIssue, shoes, { returnedOn: w.day(-36), returnCondition: 'Kullanılmış' }, 'ik')

  await w.at(-7, '11:00')
  const shifts = new Map((await w.ask(hr.ListShifts, {})).map((s) => [s.code, s.id]))
  for (const [key, shift] of [['operator', 'GUNDUZ'], ['usta', 'GUNDUZ'], ['usta2', 'AKSAM'], ['teknisyen', 'GUNDUZ']] as const) await w.run(hr.CreateShiftAssignment, { employeeId: of(key), shiftId: shifts.get(shift)!, startDate: w.day(-7), endDate: w.day(21), plannedByUserId: w.user('uretim') }, 'ik')
}

/** İzin ve masraf talepleri, işten ayrılma */
export async function hrRequests(d: Demo): Promise<void> {
  const { w } = d
  await w.at(-110)
  const of = await employees(d)
  const types = new Map((await w.ask(hr.ListLeaveTypes, {})).map((t) => [t.code, t.id]))
  const leave = async (key: string, type: string, from: number, to: number, decision: 'approve' | 'reject' | 'wait', more: Partial<hr.LeaveRequestInput> = {}) => {
    const draft = await w.run(hr.CreateLeaveRequest, { employeeId: of(key), typeId: types.get(type)!, startDate: w.day(from), endDate: w.day(to), ...more }, 'ik')
    const sent = await w.act(hr.SubmitLeaveRequest, draft, {}, 'ik')
    if (decision === 'approve') await w.act(hr.ApproveLeaveRequest, sent, {}, 'yonetici')
    if (decision === 'reject') await w.act(hr.RejectLeaveRequest, sent, { rejectReason: 'Aynı hafta sayım var, bir hafta sonraya alalım' }, 'yonetici')
  }
  const categories = new Map((await w.ask(hr.ListExpenseCategories, {})).map((c) => [c.code, c.id]))
  const expense = async (key: string, subject: string, lines: ReadonlyArray<readonly [category: string, days: number, amount: string]>) => {
    const draft = await w.run(hr.CreateExpense, { employeeId: of(key), subject, lines: lines.map(([category, offset, amount], i) => ({ spentOn: w.day(offset), categoryId: categories.get(category)!, amount, receiptNo: `FS-${key.length}${i + 1}${Math.abs(offset)}`, description: subject })) }, 'ik')
    return w.act(hr.SubmitExpense, draft, {}, 'ik')
  }
  await leave('muhasebe', 'YILLIK', -103, -99, 'approve')
  await w.at(-83)
  await leave('operator', 'RAPOR', -83, -81, 'approve', { documentNo: 'DEMO-RPR-118' })
  await w.at(-64)
  const trip = await expense('temsilci', 'Bursa müşteri ziyareti', [['YAKIT', -65, '1850'], ['YEMEK', -65, '640']])
  await w.at(-61)
  await w.act(hr.ApproveExpense, trip, {}, 'yonetici')
  await w.at(-58)
  await leave('destek', 'YILLIK', -50, -48, 'approve')
  await w.at(-44)
  await leave('depo', 'YILLIK', -31, -27, 'reject')

  // İstifa: çıkış kaydı bordroda kıdem ve izin hesabını başlatır
  await w.at(-36, '15:00')
  const job = (await w.ask(hr.ListEmployments, {})).find((e) => e.employeeId === of('ayrilan'))!
  const code = (await w.ask(hr.ListTerminationCodes, {})).find((c) => c.code === '03')!
  const ended = await w.act(hr.UpdateEmployment, job, { employeeId: job.employeeId, startDate: job.startDate, departmentId: job.departmentId, positionId: job.positionId, contractType: job.contractType, workType: job.workType, sgkWorkplace: job.sgkWorkplace, sgkNo: job.sgkNo, ...(job.managerId ? { managerId: job.managerId } : {}), endDate: w.day(-36), terminationCodeId: code.id, terminationReason: 'Kendi isteğiyle ayrıldı' }, 'ik')
  await w.act(hr.TerminateEmployment, ended, {}, 'ik')
  await w.at(-33, '10:00')
  await w.run(hr.RecordSgkFiling, { kind: 'exit', sourceId: job.id, filedOn: w.day(-33), reference: 'DEMO-CIKIS-041' }, 'ik')

  await w.at(-8)
  await leave('finans', 'YILLIK', 12, 16, 'wait')
  const fair = await expense('proje', 'Marmara Lojistik saha ziyareti', [['YOL', -9, '780'], ['YEMEK', -9, '420'], ['DIGER', -9, '150']])
  if (fair.status !== 'submitted') throw new Error('masraf formu onaya gitmedi')
  await w.at(-3)
  // Hafta sonu ya da tatil gününde açılan demoda da iş günü içersin
  await leave('ik', 'MAZERET', -1, 2, 'approve')

  // Günün işi: bitmiş raporun bildirimi, bir istifa planı ve haftaya başlayacak kişi
  await w.at(-2, '10:00')
  const report = (await w.ask(hr.ListLeaveRequests, {})).find((l) => l.typeId === types.get('RAPOR'))!
  await w.run(hr.RecordSgkFiling, { kind: 'absence', sourceId: report.id, filedOn: w.day(-58), reference: 'DEMO-RAPOR-118' }, 'ik')
  const leaving = (await w.ask(hr.ListEmployments, {})).find((e) => e.employeeId === of('usta2'))!
  await w.act(hr.UpdateEmployment, leaving, { employeeId: leaving.employeeId, startDate: leaving.startDate, departmentId: leaving.departmentId, positionId: leaving.positionId, contractType: leaving.contractType, workType: leaving.workType, sgkWorkplace: leaving.sgkWorkplace, sgkNo: leaving.sgkNo, ...(leaving.managerId ? { managerId: leaving.managerId } : {}), noticeOn: w.day(-2), endDate: w.day(40), terminationCodeId: code.id, terminationReason: 'Başka şehre taşınıyor' }, 'ik')
  await w.run(hr.HireEmployee, {
    person: { firstName: 'Ece', lastName: 'Bulut', birthDate: '1998-04-17', gender: 'female', maritalStatus: 'single', phone: '+90 532 555 60 00', email: 'ece.bulut@demo.test', address: 'İstanbul' },
    nationalId: demoTckn(260), iban: demoIban(260),
    job: { startDate: w.day(6), departmentId: leaving.departmentId, positionId: leaving.positionId, managerId: of('uretim'), contractType: 'indefinite', workType: 'full', sgkWorkplace: 'DEMO-01' },
  }, 'ik')
  await w.at(0, '07:00')
  await w.run(hr.RunDaily, {})
}
