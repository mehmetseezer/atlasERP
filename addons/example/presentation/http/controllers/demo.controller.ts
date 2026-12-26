import { respond, workspaceList, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'

/**
 * Tasarım önizlemesi: docs/design/kurumsal-v4 ekranlarının gerçek
 * @atlas/ui bileşenleriyle kurulmuş hali. Veri sabittir, veritabanına
 * dokunmaz; amaç görsel ile canlı arayüzün birebir aynı olduğunu
 * göstermek ve modül yazarlarına kalıp örneği sunmaktır.
 */
type Status = 'a' | 'o' | 's' | 'f' | 'k' | 't' | 'p'

const STATUS: Record<Status, { text: string; variant: string }> = {
  a: { text: 'Onay bekliyor', variant: 'warning' },
  o: { text: 'Onaylandı', variant: 'success' },
  s: { text: 'Sevk edildi', variant: 'info' },
  f: { text: 'Faturalandı', variant: 'neutral' },
  k: { text: 'Kredi limiti aşıldı', variant: 'danger' },
  t: { text: 'Taslak', variant: 'neutral' },
  p: { text: 'Kısmi sevk', variant: 'info' },
}

const ORDERS: ReadonlyArray<[string, string, string, string, string, string, string, Status, string]> = [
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
]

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
  const pending = orders().filter((o) => ['Onay bekliyor', 'Kredi limiti aşıldı', 'Kısmi sevk', 'Taslak'].includes(o.status.text))
  const to = links(ctx)
  const list = (id: string, label: string, items: ReturnType<typeof orders>) =>
    workspaceList(
      id,
      label,
      ['Sipariş no', 'Müşteri adı', 'Teslim tarihi', 'Sorumlu', 'Durum', '#Tutar (TRY)'],
      items,
      (o) => ({ href: to.record, cells: [o.no, o.customer, o.dueDate, o.owner, { text: o.status.text, badge: o.status.variant }, o.amount] }),
      { more: to.list, empty: 'Kayıt yok.' }
    )
  const shipped = orders().filter((o) => o.status.text === 'Sevk edildi')
  return respond.view('example::demo/workspace', {
    workspace: {
      title: 'Satış yönetimi',
      filter: { name: 'period', label: 'Dönem', value: 'month', options: [{ value: 'month', label: 'Bu ay' }, { value: 'quarter', label: 'Çeyrek' }, { value: 'year', label: 'Yıl' }] },
      groups: [
        { caption: 'Yeni', items: [{ text: 'Satış siparişi', icon: 'ti ti-plus', variant: 'primary', href: to.create }, { text: 'Teklif', icon: 'ti ti-file-description' }, { text: 'Müşteri', icon: 'ti ti-user-plus' }] },
        { caption: 'Analiz', items: [{ text: 'Satış raporları', icon: 'ti ti-report-analytics' }] },
      ],
      tiles: [
        { title: 'Bekleyen siparişler', value: String(pending.length), icon: 'ti ti-circle-check', href: '#pending' },
        { title: 'Kredi limitini aşan', value: '3', icon: 'ti ti-alert-triangle', color: 'rose', href: to.list },
        { title: 'Sevk edilenler', value: String(shipped.length), icon: 'ti ti-truck', href: '#shipped' },
        { title: 'Açık teklifler', value: '37', icon: 'ti ti-file-description' },
        { title: 'Aylık ciro', value: '2,18', suffix: 'M TRY', icon: 'ti ti-trending-up' },
      ],
      lists: [list('pending', 'Bekleyen siparişler', pending), list('shipped', 'Sevk edilenler', shipped)],
      links: [
        { title: 'Listeler', links: [{ label: 'Tüm satış siparişleri', href: to.list }, { label: 'Satış teklifleri' }, { label: 'Müşteriler' }] },
        { title: 'Raporlar', links: [{ label: 'Müşteri bazında satış' }, { label: 'Ürün bazında satış' }] },
      ],
    },
  })
}

export async function demoOrders(ctx: HttpRequestContext): Promise<HttpResponse> {
  return respond.view('example::demo/orders', { links: links(ctx), rows: orders() })
}

export async function demoOrderNew(ctx: HttpRequestContext): Promise<HttpResponse> {
  return respond.view('example::demo/order_new', { links: links(ctx) })
}

export async function demoOrderShow(ctx: HttpRequestContext): Promise<HttpResponse> {
  const lines = [
    { no: 1, sku: 'TKS-1042', text: 'Pamuklu kumaş, ham, 160 cm', warehouse: 'İZM-01', qty: '1.200', unit: 'm', price: '32,50', discount: '%10', ready: { text: 'Stokta', variant: 'success' }, net: '35.100,00' },
    { no: 2, sku: 'TKS-2210', text: 'Polyester astar, siyah', warehouse: 'İZM-01', qty: '400', unit: 'm', price: '18,75', discount: '—', ready: { text: '19.12', variant: 'warning' }, net: '7.500,00' },
    { no: 3, sku: 'AKS-0031', text: 'Metal fermuar, 20 cm', warehouse: 'İST-02', qty: '2.500', unit: 'adet', price: '1,46', discount: '—', ready: { text: 'Stokta', variant: 'success' }, net: '3.650,00' },
  ]
  return respond.view('example::demo/order', { links: links(ctx), id: ctx.params.id, lines })
}
