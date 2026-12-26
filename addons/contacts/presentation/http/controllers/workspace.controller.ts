/**
 * Cariler çalışma alanı (Modül Kitapçığı contacts, "Ekranlar"): yeni cariler, eksik bilgili
 * cariler, riskli cariler ve mükerrer şüphesi.
 */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetPartnerWorkspace } from '../../../contracts/index.ts'
import { RISK_BADGES, RISK_LABELS } from './partners.controller.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  highlight?: boolean
  alert?: boolean
}

export async function workspace(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [data, canCreate, canImport] = await Promise.all([
    ctx.queries.ask(GetPartnerWorkspace, {}),
    ctx.can('contacts.partner.create'),
    ctx.can('contacts.partner.import'),
  ])
  const c = data.counts
  const tiles: Tile[] = [
    { title: 'Etkin cari', value: String(data.total), icon: 'ti ti-address-book', href: ctx.url('partners.index') },
    { title: 'Bu ay açılan', value: String(c.newThisMonth), icon: 'ti ti-plus', href: '#new' },
    {
      title: 'Eksik bilgili',
      value: String(c.missingInfo),
      icon: 'ti ti-alert-triangle',
      href: '#missing',
      highlight: c.missingInfo > 0,
    },
    { title: 'Riskli', value: String(c.risky), icon: 'ti ti-shield', href: '#risky', alert: c.risky > 0 },
    {
      title: 'Mükerrer şüphesi',
      value: String(c.duplicateSuspects),
      icon: 'ti ti-copy',
      href: '#duplicates',
      highlight: c.duplicateSuspects > 0,
    },
  ]
  const links: Array<{ label: string; href: string }> = []
  // atlas:tiles
  return respond.view('contacts::workspace', {
    data,
    tiles,
    sideLinks: [
      {
        title: 'Cariler',
        links: [
          { label: 'Tüm cariler', href: ctx.url('partners.index') },
          { label: 'Müşteriler', href: ctx.url('partners.customers') },
          { label: 'Tedarikçiler', href: ctx.url('partners.suppliers') },
          { label: 'Potansiyel müşteriler', href: ctx.url('partners.prospects') },
        ],
      },
      {
        title: 'İşlemler ve kurulum',
        links: [
          ...(canImport ? [{ label: 'Carileri içe aktar', href: ctx.url('partners.import') }] : []),
          { label: 'Cari grupları', href: ctx.url('partner-groups.index') },
        ],
      },
      ...(links.length ? [{ title: 'Diğer kayıtlar', links }] : []),
    ],
    canCreate,
    canImport,
    riskLabels: RISK_LABELS,
    riskBadges: RISK_BADGES,
    date: (iso: string) => iso.slice(0, 10).split('-').reverse().join('.'),
    links: {
      show: (id: string) => ctx.url('partners.show', { id }),
      all: ctx.url('partners.index'),
      create: ctx.url('partners.new'),
      import: ctx.url('partners.import'),
    },
  })
}
