import { __, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'

/**
 * Tasarım önizlemesi: docs/design/kurumsal-v4 ekranlarının gerçek
 * @atlas/ui bileşenleriyle kurulmuş hali. Veri sabittir, veritabanına
 * dokunmaz; amaç görsel ile canlı arayüzün birebir aynı olduğunu
 * göstermek ve modül yazarlarına kalıp örneği sunmaktır.
 */
type Status = 'a' | 'o' | 's' | 'f' | 'k' | 't' | 'p'

const STATUS: Record<Status, { text: string; variant: string }> = translated({
  a: { text: 'Onay bekliyor', variant: 'warning' },
  o: { text: 'Onaylandı', variant: 'success' },
  s: { text: 'Sevk edildi', variant: 'info' },
  f: { text: 'Faturalandı', variant: 'neutral' },
  k: { text: 'Kredi limiti aşıldı', variant: 'danger' },
  t: { text: 'Taslak', variant: 'neutral' },
  p: { text: 'Kısmi sevk', variant: 'info' },
})

const ORDERS: ReadonlyArray<[string, string, string, string, string, string, string, Status, string]> = translated([
  ['SO-2026-0148', 'C-10042', 'Ege Tekstil Ltd.', '16.12.2026', '23.12.2026', 'İZM-01', 'Ayşe Yılmaz', 'a', '48.250,00'],
  ['SO-2026-0147', 'C-10007', 'Marmara Lojistik A.Ş.', '16.12.2026', '18.12.2026', 'İST-02', 'Mehmet Sezer', 'o', '127.900,00'],
  ['SO-2026-0146', 'C-10115', 'Karadeniz Fındık Koop.', '15.12.2026', '17.12.2026', 'İST-02', 'Zeynep Demir', 's', '86.430,50'],
  ['SO-2026-0145', 'C-10230', 'Anka Yapı Market', '15.12.2026', '16.12.2026', 'ANK-01', 'Ayşe Yılmaz', 'f', '12.780,00'],
  ['SO-2026-0144', 'C-10061', 'Doğa Organik Ürünler', '14.12.2026', '19.12.2026', 'İZM-01', 'Mehmet Sezer', 'p', '39.615,75'],
  ['SO-2026-0143', 'C-10019', 'Bosphorus Cafe Zinciri', '14.12.2026', '20.12.2026', 'İST-02', 'Can Toprak', 'k', '214.000,00'],
  ['SO-2026-0142', 'C-10304', 'Toros Tarım Makineleri', '13.12.2026', '16.12.2026', 'ADN-01', 'Zeynep Demir', 's', '58.120,00'],
  ['SO-2026-0141', 'C-10088', 'İzmir Ambalaj San.', '13.12.2026', '—', 'İZM-01', 'Can Toprak', 't', '7.450,00'],
  ['SO-2026-0140', 'C-10172', 'Kapadokya Otelcilik', '12.12.2026', '15.12.2026', 'ANK-01', 'Ayşe Yılmaz', 'f', '93.300,00'],
  ['SO-2026-0139', 'C-10003', 'Anadolu Medikal', '12.12.2026', '14.12.2026', 'ANK-01', 'Mehmet Sezer', 'o', '31.980,00'],
  ['SO-2026-0138', 'C-10251', 'Çukurova Un Fabrikası', '11.12.2026', '13.12.2026', 'ADN-01', 'Zeynep Demir', 'f', '142.600,00'],
  ['SO-2026-0137', 'C-10042', 'Ege Tekstil Ltd.', '11.12.2026', '12.12.2026', 'İZM-01', 'Ayşe Yılmaz', 'f', '22.410,00'],
  ['SO-2026-0136', 'C-10140', 'Trakya Süt Ürünleri', '10.12.2026', '12.12.2026', 'İST-02', 'Can Toprak', 's', '67.250,00'],
  ['SO-2026-0135', 'C-10199', 'Göller Bölgesi Gül Yağı', '10.12.2026', '11.12.2026', 'ANK-01', 'Mehmet Sezer', 'f', '18.900,00'],
])

function orders() {
  return ORDERS.map(([no, account, customer, orderDate, dueDate, warehouse, owner, status, amount], i) => ({
    no,
    account,
    customer,
    orderDate,
    dueDate,
    warehouse,
    owner,
    status: STATUS[status],
    amount,
    selected: i === 0 || i === 4,
  }))
}

function links(ctx: HttpRequestContext) {
  return {
    workspace: ctx.url('demo.workspace'),
    list: ctx.url('demo.orders'),
    create: ctx.url('demo.orders.new'),
    record: ctx.url('demo.orders.show', { id: 'SO-2026-0148' }),
  }
}

export async function demoWorkspace(ctx: HttpRequestContext): Promise<HttpResponse> {
  const pending = orders().filter((o) => [__('Onay bekliyor'), __('Kredi limiti aşıldı'), __('Kısmi sevk'), __('Taslak')].includes(o.status.text))
  return respond.view('example::demo/workspace', { links: links(ctx), rows: [...pending, orders()[1]].slice(0, 6) })
}

export async function demoOrders(ctx: HttpRequestContext): Promise<HttpResponse> {
  return respond.view('example::demo/orders', { links: links(ctx), rows: orders() })
}

export async function demoOrderNew(ctx: HttpRequestContext): Promise<HttpResponse> {
  return respond.view('example::demo/order_new', { links: links(ctx) })
}

export async function demoOrderShow(ctx: HttpRequestContext): Promise<HttpResponse> {
  const lines = [
    { no: 1, sku: 'TKS-1042', text: __('Pamuklu kumaş, ham, 160 cm'), warehouse: __('İZM-01'), qty: '1.200', unit: 'm', price: '32,50', discount: '%10', ready: { text: __('Stokta'), variant: 'success' }, net: '35.100,00' },
    { no: 2, sku: 'TKS-2210', text: __('Polyester astar, siyah'), warehouse: __('İZM-01'), qty: '400', unit: 'm', price: '18,75', discount: '—', ready: { text: '19.12', variant: 'warning' }, net: '7.500,00' },
    { no: 3, sku: 'AKS-0031', text: __('Metal fermuar, 20 cm'), warehouse: __('İST-02'), qty: '2.500', unit: 'adet', price: '1,46', discount: '—', ready: { text: __('Stokta'), variant: 'success' }, net: '3.650,00' },
  ]
  return respond.view('example::demo/order', { links: links(ctx), id: ctx.params.id, lines })
}
