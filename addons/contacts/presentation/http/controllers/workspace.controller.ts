/**
 * Cariler çalışma alanı (Modül Kitapçığı contacts, "Ekranlar"): yeni cariler, eksik bilgili
 * cariler, riskli cariler ve mükerrer şüphesi.
 */
import { respond, workspaceList, type HttpRequestContext, type HttpResponse, type WorkspaceTile } from '@atlas/sdk'
import { GetPartnerWorkspace } from '../../../contracts/index.ts'
import { RISK_BADGES, RISK_LABELS } from './partners.controller.ts'
// atlas:imports


export async function workspace(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [data, canCreate, canImport] = await Promise.all([
    ctx.queries.ask(GetPartnerWorkspace, {}),
    ctx.can('contacts.partner.create'),
    ctx.can('contacts.partner.import'),
  ])
  const c = data.counts
  const tiles: WorkspaceTile[] = [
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
  const all = ctx.url('partners.index')
  const show = (id: string) => ctx.url('partners.show', { id })
  const dmy = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.')
  return respond.view('contacts::workspace', {
    workspace: {
      title: 'Cariler',
      groups: [
        {
          caption: 'Kayıt',
          items: [
            ...(canCreate ? [{ text: 'Yeni cari', icon: 'ti ti-plus', variant: 'primary', href: ctx.url('partners.new') }] : []),
            ...(canImport ? [{ text: 'İçe aktar', icon: 'ti ti-upload', href: ctx.url('partners.import') }] : []),
          ],
        },
      ],
      tiles,
      lists: [
        workspaceList(
          'risky',
          'Riskli cariler',
          ['Kod', 'Unvan', 'Risk', 'Telefon'],
          data.risky,
          (p) => ({ href: show(p.id), cells: [p.code, p.name, { text: RISK_LABELS[p.riskStatus]!, badge: RISK_BADGES[p.riskStatus]! }, p.phone] }),
          { count: c.risky, more: all, empty: 'İzlemeye alınan ya da bloke edilen cari yok.' }
        ),
        workspaceList('missing', 'Eksik bilgili cariler', ['Kod', 'Unvan', 'Eksik'], data.missingInfo, (p) => ({ href: show(p.id), cells: [p.code, p.name, p.missing.join(' ')] }), {
          count: c.missingInfo,
          more: all,
          empty: 'Fatura adresi, telefon ya da e-postası eksik cari yok.',
        }),
        workspaceList(
          'duplicates',
          'Mükerrer şüphesi',
          ['Neden', 'Cari', 'Eşleşen cari'],
          data.duplicateSuspects,
          (g) => {
            const [first, ...others] = g.partners
            return {
              cells: [
                g.reason,
                first ? { text: first.code, href: show(first.id), note: first.name } : '',
                others.length === 1 ? { text: others[0]!.code, href: show(others[0]!.id), note: others[0]!.name } : others.map((p) => `${p.code} ${p.name}`).join(' · '),
              ],
            }
          },
          { count: c.duplicateSuspects, empty: 'Aynı unvan, telefon ya da e-postayı paylaşan etkin cari yok.' }
        ),
        workspaceList('new', 'Bu ay açılanlar', ['Kod', 'Unvan', 'Açılış'], data.newThisMonth, (p) => ({ href: show(p.id), cells: [p.code, p.name, dmy(p.createdAt)] }), {
          count: c.newThisMonth,
          more: all,
          empty: 'Bu ay açılan cari yok.',
        }),
      ],
      links: [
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
    },
  })
}
