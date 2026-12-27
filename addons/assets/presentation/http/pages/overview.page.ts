/**
 * Sabit kıymet panosu sayfası (üreten: atlas make:page). Yerleşim builder/pages/overview.json tanımından gelir ve Module
 * builder ekranında düzenlenir; blokları ui::page görünümü gerçek ekran parçalarıyla çizer.
 */
import { translated } from '@atlas/kernel'
import { buildPage, respond, type HttpRequestContext, type HttpResponse, type PageDefinition } from '@atlas/sdk'
import { ReadOverviewPage } from '../../../contracts/index.ts'

export const PAGE: PageDefinition = translated({
  id: 'overview',
  title: 'Sabit kıymet panosu',
  module: 'Sabit kıymetler',
  sources: {
    asset: {
      label: 'Sabit kıymetler',
      href: '/assets/assets',
      labels: ['code', 'name'],
      fields: [
        { name: 'code', label: 'Kod', kind: 'text' },
        { name: 'name', label: 'Ad', kind: 'text' },
        { name: 'classId', label: 'Sınıf', kind: 'ref', source: 'asset-class' },
        { name: 'acquisitionCost', label: 'Edinim bedeli (TL)', kind: 'number', digits: 2 },
        { name: 'warrantyUntil', label: 'Garanti bitişi', kind: 'date' },
        { name: 'status', label: 'Durum', kind: 'enum', options: { draft: 'Taslak', in_service: 'Kullanımda' } },
      ],
    },
    'asset-class': { label: 'Kıymet sınıfları', href: '/assets/classes', labels: ['code', 'name'], fields: [] },
    'depreciation-run': {
      label: 'Amortisman çalıştırmaları',
      href: '/assets/depreciation-runs',
      labels: ['number'],
      fields: [{ name: 'status', label: 'Durum', kind: 'enum', options: { draft: 'Taslak', posted: 'Kesinleşti' } }],
    },
    'pending-acquisition': {
      label: 'Bekleyen edinimler',
      href: '/assets/pending-acquisitions',
      labels: ['invoiceNo'],
      fields: [
        {
          name: 'status',
          label: 'Durum',
          kind: 'enum',
          options: { pending: 'Bekliyor', carded: 'Karta dönüştürüldü', ignored: 'Yok sayıldı' },
        },
      ],
    },
  },
  blocks: [
    {
      type: 'section',
      columns: 4,
      blocks: [
        {
          type: 'stat-card',
          source: 'pending-acquisition',
          title: 'Bekleyen edinim',
          where: [{ field: 'status', is: 'in', values: ['pending'] }],
          icon: 'ti ti-inbox',
        },
        {
          type: 'stat-card',
          source: 'asset',
          title: 'Kullanımdaki kıymet',
          where: [{ field: 'status', is: 'in', values: ['in_service'] }],
          icon: 'ti ti-building-factory',
        },
        {
          type: 'stat-card',
          source: 'asset',
          title: 'Kullanımdaki kıymetlerin bedeli',
          measure: 'acquisitionCost',
          where: [{ field: 'status', is: 'in', values: ['in_service'] }],
          color: 'emerald',
        },
        {
          type: 'stat-card',
          source: 'depreciation-run',
          title: 'Taslak amortisman',
          where: [{ field: 'status', is: 'in', values: ['draft'] }],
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
          source: 'asset',
          title: 'Sınıfa göre edinim bedeli',
          group: 'classId',
          measure: 'acquisitionCost',
          where: [{ field: 'status', is: 'in', values: ['in_service'] }],
        },
        {
          type: 'data-table',
          source: 'asset',
          title: 'Garantisi bu ay bitenler',
          columns: ['code', 'name', 'warrantyUntil'],
          sort: 'warrantyUntil',
          limit: 8,
          where: [{ field: 'warrantyUntil', is: 'month' }],
        },
      ],
    },
  ],
})

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  return respond.view('ui::page/index', { ...buildPage(PAGE, await ctx.queries.ask(ReadOverviewPage, {}), ctx.query) })
}
