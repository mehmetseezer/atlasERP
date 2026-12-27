/**
 * Proje özeti sayfası (üreten: atlas make:page). Yerleşim builder/pages/overview.json tanımından gelir ve Module
 * builder ekranında düzenlenir; blokları ui::page görünümü gerçek ekran parçalarıyla çizer.
 */
import { translated } from '@atlas/kernel'
import { buildPage, respond, type HttpRequestContext, type HttpResponse, type PageDefinition } from '@atlas/sdk'
import { ReadOverviewPage } from '../../../contracts/index.ts'

export const PAGE: PageDefinition = translated({
  id: 'overview',
  title: 'Proje özeti',
  module: 'Proje',
  sources: {
    project: {
      label: 'Projeler',
      href: '/project/projects',
      labels: ['code', 'name'],
      fields: [
        { name: 'code', label: 'Proje kodu', kind: 'text' },
        { name: 'name', label: 'Proje adı', kind: 'text' },
        { name: 'managerUserId', label: 'Proje yöneticisi', kind: 'ref', source: 'base.user' },
        { name: 'endDate', label: 'Bitiş', kind: 'date' },
        {
          name: 'status',
          label: 'Durum',
          kind: 'enum',
          options: { draft: 'Hazırlık', active: 'Sürüyor', on_hold: 'Beklemede', done: 'Tamamlandı', cancelled: 'İptal' },
        },
      ],
    },
    task: {
      label: 'Görevler',
      href: '/project/tasks',
      labels: ['number', 'name'],
      fields: [
        { name: 'number', label: 'Görev no', kind: 'text' },
        { name: 'name', label: 'Görev', kind: 'text' },
        { name: 'projectId', label: 'Proje', kind: 'ref', source: 'project' },
        { name: 'statusId', label: 'Durum', kind: 'ref', source: 'task-status' },
        { name: 'plannedEnd', label: 'Termin', kind: 'date' },
      ],
    },
    'task-status': { label: 'Görev durumları', href: '/project/task-statuses', labels: ['code', 'name'], fields: [] },
    timesheet: {
      label: 'Zaman kayıtları',
      href: '/project/timesheets',
      labels: ['projectId'],
      fields: [
        { name: 'projectId', label: 'Proje', kind: 'ref', source: 'project' },
        { name: 'userId', label: 'Kişi', kind: 'ref', source: 'base.user' },
        { name: 'workDate', label: 'Tarih', kind: 'date' },
        { name: 'hours', label: 'Süre (saat)', kind: 'number', digits: 0 },
        {
          name: 'status',
          label: 'Durum',
          kind: 'enum',
          options: { draft: 'Taslak', submitted: 'Onayda', approved: 'Onaylandı', invoiced: 'Faturalandı' },
        },
      ],
    },
    'base.user': { label: 'Sistem yönetimi: user', labels: ['name'], fields: [] },
  },
  blocks: [
    {
      type: 'section',
      columns: 4,
      blocks: [
        {
          type: 'stat-card',
          source: 'project',
          title: 'Süren proje',
          where: [{ field: 'status', is: 'in', values: ['active'] }],
          icon: 'ti ti-briefcase',
          color: 'emerald',
        },
        {
          type: 'stat-card',
          source: 'project',
          title: 'Bekleyen proje',
          where: [{ field: 'status', is: 'in', values: ['on_hold'] }],
          icon: 'ti ti-player-pause',
          color: 'amber',
        },
        {
          type: 'stat-card',
          source: 'timesheet',
          title: 'Onay bekleyen zaman kaydı',
          where: [{ field: 'status', is: 'in', values: ['submitted'] }],
          icon: 'ti ti-hourglass',
        },
        {
          type: 'stat-card',
          source: 'task',
          title: 'Bu ay termini olan görev',
          where: [{ field: 'plannedEnd', is: 'month' }],
          icon: 'ti ti-calendar',
        },
      ],
    },
    {
      type: 'section',
      columns: 2,
      blocks: [
        { type: 'chart', source: 'task', title: 'Duruma göre görev', group: 'statusId' },
        {
          type: 'data-table',
          source: 'task',
          title: 'Termini bu ay olan görevler',
          columns: ['number', 'name', 'projectId', 'statusId', 'plannedEnd'],
          sort: 'plannedEnd',
          limit: 8,
          where: [{ field: 'plannedEnd', is: 'month' }],
        },
      ],
    },
    {
      type: 'section',
      columns: 2,
      blocks: [
        {
          type: 'data-table',
          source: 'timesheet',
          title: 'Onay bekleyen zaman',
          columns: ['projectId', 'userId', 'workDate', 'hours'],
          sort: 'workDate',
          limit: 8,
          where: [{ field: 'status', is: 'in', values: ['submitted'] }],
        },
        {
          type: 'data-table',
          source: 'project',
          title: 'Bu ay biten projeler',
          columns: ['code', 'name', 'managerUserId', 'endDate'],
          sort: 'endDate',
          limit: 8,
          where: [{ field: 'endDate', is: 'month' }],
        },
      ],
    },
  ],
})

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  return respond.view('ui::page/index', { ...buildPage(PAGE, await ctx.queries.ask(ReadOverviewPage, {}), ctx.query) })
}
