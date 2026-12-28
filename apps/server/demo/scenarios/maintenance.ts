/** Bakım: makineler, planlı bakım, arıza, yedek parça ve açık bildirimler. */
import * as maintenance from '@atlas/addon-maintenance/contracts'
import * as manufacturing from '@atlas/addon-manufacturing/contracts'
import type { Demo } from '../demo.ts'

export async function maintenanceSetup({ w, catalog: { variants: v } }: Demo): Promise<void> {
  await w.at(-119)
  await w.run(maintenance.LoadDefaultEquipmentTypes, {})
  await w.run(maintenance.LoadDefaultFailureCodes, {})
  const settings = await w.ask(maintenance.GetMaintenanceSettings, {})
  await w.run(maintenance.UpdateMaintenanceSettings, { ...settings, hourlyCost: '320', verifyStep: false, leadDays: 5 })
  const types = new Map((await w.ask(maintenance.ListEquipmentTypes, {})).map((t) => [t.code, t.id]))
  const centers = new Map((await w.ask(manufacturing.ListWorkcenters, {})).map((c) => [c.code, c.id]))
  const team = await w.run(maintenance.CreateTeam, { code: 'BKM', name: 'Fabrika bakım ekibi', managerId: w.user('bakim'), active: true, lines: [{ userId: w.user('bakim') }, { userId: w.user('teknisyen') }] })
  const equipment = async (code: string, name: string, type: string, criticality: 'A' | 'B' | 'C', more: Partial<maintenance.EquipmentInput> = {}) =>
    (await w.run(maintenance.CreateEquipment, { code, name, typeId: types.get(type)!, criticality, teamId: team.id, location: 'Fabrika', commissionedOn: '2023-04-10', ...more })).id
  const saw = await equipment('MK-01', 'Panel ebatlama makinesi', 'MAKINE', 'A', { workcenterId: centers.get('KES')!, manufacturer: 'Teknik Makine', model: 'PE-3200', serialNo: 'PE32-1187', warrantyUntil: w.day(140) })
  const bander = await equipment('MK-02', 'Kenar bantlama makinesi', 'MAKINE', 'A', { workcenterId: centers.get('BNT')!, manufacturer: 'Teknik Makine', model: 'KB-500', serialNo: 'KB5-0642' })
  const compressor = await equipment('KM-01', 'Vidalı kompresör', 'KOMPRESOR', 'B', { model: 'VK-22' })
  await equipment('FK-01', 'Akülü forklift 2 ton', 'KALDIRMA', 'B')

  const checklist = await w.run(maintenance.CreateChecklist, {
    code: 'AYLIK-PE', name: 'Aylık ebatlama bakımı', active: true,
    lines: [
      { question: 'Koruyucular yerinde mi?', kind: 'yes_no', mandatory: true },
      { question: 'Mil salgısı', kind: 'measure', mandatory: true, unit: 'mm', minValue: '0', maxValue: '0.05' },
      { question: 'Gözlem', kind: 'note', mandatory: false },
    ],
  })
  await w.run(maintenance.CreatePlan, { name: 'Ebatlama aylık bakım', equipmentId: saw, basis: 'calendar', intervalCount: 1, intervalUnit: 'month', nextDueOn: w.day(-91), checklistId: checklist.id, teamId: team.id, technicianId: w.user('teknisyen'), priority: 'normal', estimatedMinutes: 90, stopsEquipment: false, lines: [{ variantId: v.rulman, qty: '1' }] })
  await w.run(maintenance.CreatePlan, { name: 'Kompresör üç aylık yağ ve filtre', equipmentId: compressor, basis: 'calendar', intervalCount: 3, intervalUnit: 'month', nextDueOn: w.day(4), teamId: team.id, priority: 'high', estimatedMinutes: 60, stopsEquipment: true, lines: [{ partName: 'Hava filtresi', qty: '1' }] })
  const meter = await w.run(maintenance.CreateMeter, { equipmentId: bander, name: 'Çalışma saati', unit: 'hour', active: true })
  await w.run(maintenance.CreatePlan, { name: 'Bantlama 250 saat bakımı', equipmentId: bander, basis: 'meter', meterId: meter.id, meterInterval: '250', nextDueMeter: '1500', teamId: team.id, priority: 'normal', estimatedMinutes: 120, stopsEquipment: false, lines: [] })
  for (const [offset, value] of [[-118, '1240'], [-88, '1322'], [-58, '1405'], [-29, '1478'], [-3, '1512']] as const) {
    await w.at(offset, '17:30')
    await w.run(maintenance.CreateMeterReading, { meterId: meter.id, readOn: w.day(offset), value })
  }
}

/** Planlı bakımlar: açılan iş emirleri listesiyle, parçasıyla ve işçiliğiyle kapanır */
export async function preventiveMaintenance({ w, catalog }: Demo): Promise<void> {
  for (const offset of [-91, -61, -31]) {
    await w.at(offset, '07:15')
    await w.run(maintenance.RunPlans, {})
    for (const order of (await w.ask(maintenance.ListWorkOrders, {})).filter((o) => o.type === 'preventive' && (o.status === 'scheduled' || o.status === 'draft'))) {
      await w.at(offset, '07:30')
      await w.step(maintenance.StartWorkOrder, maintenance.GetWorkOrder, order.id, {}, 'teknisyen')
      const { checks, parts } = await w.ask(maintenance.GetWorkOrderExecution, { id: order.id })
      const answers = checks.map((c) => ({ checkId: c.id, answer: c.kind === 'yes_no' ? 'yes' : c.kind === 'measure' ? (offset === -31 ? '0.04' : '0.02') : 'Talaş kanalı temizlendi' }))
      if (answers.length) await w.run(maintenance.SaveWorkOrderChecks, { id: order.id, answers }, 'teknisyen')
      for (const part of parts) if (part.variantId) await w.run(maintenance.IssueWorkOrderPart, { id: order.id, partId: part.id, qty: part.plannedQty, warehouseId: catalog.warehouses.main }, 'teknisyen')
      await w.run(maintenance.AddWorkOrderLabor, { id: order.id, workedOn: w.day(offset), minutes: 85 }, 'teknisyen')
      await w.at(offset, '08:10')
      await w.step(maintenance.CompleteWorkOrder, maintenance.GetWorkOrder, order.id, { resolution: 'Rulman değişti, ayarlar yapıldı' }, 'teknisyen')
    }
  }
  await w.at(0, '07:10')
  await w.run(maintenance.RunPlans, {})
}

/** Arıza: operatör bildirir, iş merkezi durur, parça değişir, üretim yeniden başlar */
export async function breakdown(d: Demo): Promise<void> {
  const { w, catalog } = d
  const machine = async (code: string) => (await w.ask(maintenance.ListEquipmentList, {})).find((e) => e.code === code)!.id
  const failure = async (code: string) => (await w.ask(maintenance.ListFailureCodes, {})).find((f) => f.code === code)!.id
  await w.at(-65, '09:20')
  const saw = await machine('MK-01')
  const request = await w.run(maintenance.CreateRequest, { equipmentId: saw, description: 'Testere keserken titriyor, yüzeyde iz bırakıyor', equipmentStopped: true, priority: 'urgent', failureCodeId: await failure('RULMAN'), reportedById: w.user('operator') }, 'operator')
  await w.at(-65, '09:35')
  const { workOrderId } = await w.act(maintenance.AcceptRequest, request, {}, 'bakim')
  const id = workOrderId!
  await w.step(maintenance.StartWorkOrder, maintenance.GetWorkOrder, id, {}, 'teknisyen')
  for (const [variantId, qty] of [[catalog.variants.bicak, '1'], [catalog.variants.rulman, '2']] as const) {
    const { partId } = await w.run(maintenance.AddWorkOrderPart, { id, variantId, qty }, 'teknisyen')
    await w.run(maintenance.IssueWorkOrderPart, { id, partId, qty, warehouseId: catalog.warehouses.main }, 'teknisyen')
  }
  await w.at(-65, '13:05')
  await w.run(maintenance.AddWorkOrderLabor, { id, workedOn: w.day(-65), minutes: 200 }, 'teknisyen')
  await w.step(maintenance.CompleteWorkOrder, maintenance.GetWorkOrder, id, { resolution: 'Mil rulmanları ve bıçak değişti', rootCause: 'Rulman ömrünü doldurmuş; aylık planda salgı ölçümü eklendi' }, 'teknisyen')

  // Parça bekleyen kompresör işi
  await w.at(-4, '10:10')
  const leak = await w.run(maintenance.CreateWorkOrder, { subject: 'Kompresörde hava kaçağı', equipmentId: await machine('KM-01'), type: 'corrective', priority: 'high', failureCodeId: await failure('HAVA'), technicianId: w.user('teknisyen'), plannedStart: w.day(-4), stopsEquipment: false, description: 'Basınç 7 bardan 5,5 bara düşüyor' }, 'bakim')
  await w.step(maintenance.ScheduleWorkOrder, maintenance.GetWorkOrder, leak.id, {}, 'bakim')
  await w.step(maintenance.StartWorkOrder, maintenance.GetWorkOrder, leak.id, {}, 'teknisyen')
  await w.run(maintenance.AddWorkOrderPart, { id: leak.id, partName: 'Yağ separatör contası', qty: '1' }, 'teknisyen')
  await w.step(maintenance.WaitWorkOrder, maintenance.GetWorkOrder, leak.id, {}, 'teknisyen')
  // Henüz bakılmamış bildirim
  await w.at(0, '08:05')
  await w.run(maintenance.CreateRequest, { equipmentId: await machine('FK-01'), description: 'Akü sabah tam dolu görünmüyor, öğlene kadar bitiyor', equipmentStopped: false, priority: 'normal', reportedById: w.user('depo') }, 'depo')
}
