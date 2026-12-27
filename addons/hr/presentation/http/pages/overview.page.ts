/**
 * İK panosu sayfası (üreten: atlas make:page). Yerleşim builder/pages/overview.json tanımından gelir ve Module
 * builder ekranında düzenlenir; blokları ui::page görünümü gerçek ekran parçalarıyla çizer.
 */
import { translated } from '@atlas/kernel'
import { buildPage, respond, type HttpRequestContext, type HttpResponse, type PageDefinition } from '@atlas/sdk'
import { ReadOverviewPage } from '../../../contracts/index.ts'

export const PAGE: PageDefinition = translated({
  id: 'overview',
  title: 'İK panosu',
  module: 'İnsan kaynakları',
  sources: {
    department: { label: 'Departmanlar', href: '/hr/departments', labels: ['code', 'name'], fields: [] },
    employee: {
      label: 'Personeller',
      href: '/hr/employees',
      labels: ['number', 'name'],
      fields: [
        {
          name: 'stage',
          label: 'Durum',
          kind: 'enum',
          options: { candidate: 'İşe giriş hazırlığı', active: 'Çalışıyor', terminated: 'Ayrıldı' },
        },
        { name: 'departmentId', label: 'Departman', kind: 'ref', source: 'department' },
      ],
    },
    employment: {
      label: 'İstihdam dönemleri',
      href: '/hr/employments',
      labels: ['number'],
      fields: [
        { name: 'employeeId', label: 'Personel', kind: 'ref', source: 'employee' },
        { name: 'positionId', label: 'Pozisyon', kind: 'ref', source: 'position' },
        { name: 'probationEnd', label: 'Deneme süresi bitişi', kind: 'date' },
        { name: 'endDate', label: 'Son çalışma günü', kind: 'date' },
        {
          name: 'status',
          label: 'Durum',
          kind: 'enum',
          options: { draft: 'Hazırlık', active: 'Çalışıyor', ended: 'Ayrıldı' },
        },
      ],
    },
    'leave-request': {
      label: 'İzin talepleri',
      href: '/hr/leave-requests',
      labels: ['number'],
      fields: [
        { name: 'number', label: 'Talep no', kind: 'text' },
        { name: 'employeeId', label: 'Personel', kind: 'ref', source: 'employee' },
        { name: 'typeId', label: 'İzin türü', kind: 'ref', source: 'leave-type' },
        { name: 'startDate', label: 'Başlangıç', kind: 'date' },
        { name: 'endDate', label: 'Bitiş (dahil)', kind: 'date' },
        { name: 'days', label: 'İzin günü', kind: 'number', digits: 0 },
        {
          name: 'status',
          label: 'Durum',
          kind: 'enum',
          options: {
            draft: 'Taslak',
            submitted: 'Yönetici onayında',
            pending_approval: 'Onay bekliyor',
            approved: 'Onaylandı',
            rejected: 'Reddedildi',
            cancelled: 'İptal',
          },
        },
      ],
    },
    'leave-type': { label: 'İzin türleri', href: '/hr/leave-types', labels: ['code', 'name'], fields: [] },
    position: { label: 'Pozisyonlar', href: '/hr/positions', labels: ['code', 'name'], fields: [] },
  },
  blocks: [
    {
      type: 'section',
      columns: 4,
      blocks: [
        {
          type: 'stat-card',
          source: 'employee',
          title: 'Çalışan personel',
          where: [{ field: 'stage', is: 'in', values: ['active'] }],
          icon: 'ti ti-users',
        },
        {
          type: 'stat-card',
          source: 'leave-request',
          title: 'Onay bekleyen izin',
          where: [{ field: 'status', is: 'in', values: ['submitted', 'pending_approval'] }],
          color: 'amber',
          icon: 'ti ti-hourglass',
        },
        {
          type: 'stat-card',
          source: 'leave-request',
          title: 'Bu ay başlayan izin',
          where: [{ field: 'status', is: 'in', values: ['approved'] }, { field: 'startDate', is: 'month' }],
          color: 'emerald',
        },
        {
          type: 'stat-card',
          source: 'employment',
          title: 'Bu ay ayrılan',
          where: [{ field: 'status', is: 'in', values: ['ended'] }, { field: 'endDate', is: 'month' }],
          color: 'rose',
        },
      ],
    },
    {
      type: 'section',
      columns: 2,
      blocks: [
        {
          type: 'data-table',
          source: 'leave-request',
          title: 'Onay bekleyen izin talepleri',
          columns: ['number', 'employeeId', 'typeId', 'startDate', 'days'],
          sort: 'startDate',
          limit: 8,
          where: [{ field: 'status', is: 'in', values: ['submitted', 'pending_approval'] }],
        },
        {
          type: 'chart',
          source: 'employee',
          title: 'Departmana göre personel',
          group: 'departmentId',
          where: [{ field: 'stage', is: 'in', values: ['active'] }],
        },
      ],
    },
    {
      type: 'section',
      columns: 2,
      blocks: [
        {
          type: 'data-table',
          source: 'employment',
          title: 'Deneme süresi bu ay bitenler',
          columns: ['employeeId', 'positionId', 'probationEnd'],
          sort: 'probationEnd',
          limit: 8,
          where: [{ field: 'status', is: 'in', values: ['active'] }, { field: 'probationEnd', is: 'month' }],
        },
        {
          type: 'data-table',
          source: 'leave-request',
          title: 'Bu ay başlayan izinler',
          columns: ['employeeId', 'typeId', 'startDate', 'endDate'],
          sort: 'startDate',
          limit: 8,
          where: [{ field: 'status', is: 'in', values: ['approved'] }, { field: 'startDate', is: 'month' }],
        },
      ],
    },
  ],
})

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  return respond.view('ui::page/index', { ...buildPage(PAGE, await ctx.queries.ask(ReadOverviewPage, {}), ctx.query) })
}
