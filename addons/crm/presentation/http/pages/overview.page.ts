/**
 * CRM panosu sayfası (üreten: atlas make:page). Yerleşim builder/pages/overview.json tanımından gelir ve Module
 * builder ekranında düzenlenir; blokları ui::page görünümü gerçek ekran parçalarıyla çizer.
 */
import { translated } from '@atlas/kernel'
import { buildPage, respond, type HttpRequestContext, type HttpResponse, type PageDefinition } from '@atlas/sdk'
import { ReadOverviewPage } from '../../../contracts/index.ts'

export const PAGE: PageDefinition = translated({
  id: 'overview',
  title: 'CRM panosu',
  module: 'Müşteri ilişkileri',
  sources: {
    activity: {
      label: 'Aktiviteler',
      href: '/crm/activities',
      labels: ['subject'],
      fields: [
        {
          name: 'kind',
          label: 'Tür',
          kind: 'enum',
          options: { call: 'Arama', meeting: 'Toplantı', email: 'E-posta', task: 'Görev' },
        },
        { name: 'subject', label: 'Konu', kind: 'text' },
        { name: 'dueOn', label: 'Tarih', kind: 'date' },
        { name: 'ownerId', label: 'Sahip', kind: 'ref', source: 'base.user' },
        { name: 'status', label: 'Durum', kind: 'enum', options: { planned: 'Planlandı', done: 'Yapıldı' } },
      ],
    },
    lead: {
      label: 'Adaylar',
      href: '/crm/leads',
      labels: ['number', 'title'],
      fields: [{ name: 'sourceId', label: 'Kaynak', kind: 'ref', source: 'source' }],
    },
    opportunity: {
      label: 'Fırsatlar',
      href: '/crm/opportunities',
      labels: ['number', 'name'],
      fields: [
        { name: 'name', label: 'Ad', kind: 'text' },
        { name: 'partnerId', label: 'Cari', kind: 'ref', source: 'contacts.partner' },
        { name: 'stageId', label: 'Aşama', kind: 'ref', source: 'stage' },
        { name: 'expectedRevenue', label: 'Beklenen gelir', kind: 'number', digits: 2 },
        { name: 'expectedClose', label: 'Beklenen kapanış', kind: 'date' },
        { name: 'ownerId', label: 'Sahip', kind: 'ref', source: 'base.user' },
        {
          name: 'status',
          label: 'Durum',
          kind: 'enum',
          options: { open: 'Açık', quoted: 'Teklif verildi', won: 'Kazanıldı', lost: 'Kaybedildi' },
        },
      ],
    },
    source: { label: 'Kaynaklar', href: '/crm/sources', labels: ['code', 'name'], fields: [] },
    stage: { label: 'Aşamalar', href: '/crm/stages', labels: ['code', 'name'], fields: [] },
    'base.user': { label: 'Sistem yönetimi: user', labels: ['name'], fields: [] },
    'contacts.partner': { label: 'Cariler: partner', href: '/contacts/partners', labels: ['code', 'name'], fields: [] },
  },
  blocks: [
    {
      type: 'section',
      columns: 4,
      blocks: [
        { type: 'form-field', source: 'opportunity', field: 'ownerId', label: 'Fırsat sahibi' },
        { type: 'form-field', span: 2, source: 'opportunity', field: 'expectedClose' },
      ],
    },
    {
      type: 'section',
      columns: 4,
      blocks: [
        {
          type: 'stat-card',
          source: 'opportunity',
          title: 'Açık fırsat',
          where: [{ field: 'status', is: 'in', values: ['open', 'quoted'] }],
          icon: 'ti ti-target-arrow',
        },
        {
          type: 'stat-card',
          source: 'opportunity',
          title: 'Beklenen gelir',
          measure: 'expectedRevenue',
          where: [{ field: 'status', is: 'in', values: ['open', 'quoted'] }],
          color: 'emerald',
        },
        {
          type: 'stat-card',
          source: 'opportunity',
          title: 'Kapanışı geçmiş',
          where: [{ field: 'status', is: 'in', values: ['open', 'quoted'] }, { field: 'expectedClose', is: 'past' }],
          color: 'rose',
        },
        {
          type: 'stat-card',
          source: 'activity',
          title: 'Geciken aktivite',
          where: [{ field: 'status', is: 'in', values: ['planned'] }, { field: 'dueOn', is: 'past' }],
          color: 'amber',
        },
      ],
    },
    {
      type: 'section',
      columns: 2,
      blocks: [
        {
          type: 'chart',
          source: 'opportunity',
          title: 'Aşamaya göre beklenen gelir',
          group: 'stageId',
          measure: 'expectedRevenue',
          where: [{ field: 'status', is: 'in', values: ['open', 'quoted'] }],
        },
        { type: 'chart', source: 'lead', title: 'Kaynağa göre aday', group: 'sourceId' },
        {
          type: 'data-table',
          source: 'opportunity',
          title: 'Kapanması yaklaşan fırsatlar',
          columns: ['name', 'partnerId', 'expectedClose', 'expectedRevenue'],
          sort: 'expectedClose',
          limit: 8,
          where: [{ field: 'status', is: 'in', values: ['open', 'quoted'] }],
        },
        {
          type: 'data-table',
          source: 'activity',
          title: 'Bekleyen aktiviteler',
          columns: ['subject', 'kind', 'dueOn', 'ownerId'],
          sort: 'dueOn',
          limit: 8,
          where: [{ field: 'status', is: 'in', values: ['planned'] }],
        },
      ],
    },
  ],
})

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  return respond.view('ui::page/index', { ...buildPage(PAGE, await ctx.queries.ask(ReadOverviewPage, {}), ctx.query) })
}
