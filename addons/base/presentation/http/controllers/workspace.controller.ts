/**
 * Sistem yönetimi çalışma alanı (Modül Kitapçığı base, "Ekranlar ve menü"): kullanıcı sayısı,
 * bekleyen onaylar, kur güncelleme durumu ve kurulu modüller. Kullanıcı yalnızca izni olan
 * kutucukları görür; izin denetimi sorguların kendisinde de yapılır.
 */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ListApprovalRequests,
  ListCurrencyRates,
  ListModules,
  ListUsers,
  type ApprovalRequestDto,
} from '../../../contracts/index.ts'
import { money, STATUS_BADGES } from './approval.controller.ts'

const istanbulToday = (now: Date) => now.toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' })

/** Bugünden önceki son iş günü (hafta sonu atlanır; resmi tatiller TCMB'nin bülten yayınlamamasıyla zaten görünür). */
export function previousBusinessDay(today: string): string {
  const d = new Date(`${today}T12:00:00Z`)
  do d.setUTCDate(d.getUTCDate() - 1)
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6)
  return d.toISOString().slice(0, 10)
}

const longDate = (ymd: string) => {
  const [y, m, d] = ymd.split('-')
  return `${d}.${m}.${y}`
}

async function optional<T>(can: boolean, load: () => Promise<T>): Promise<T | undefined> {
  if (!can) return undefined
  try {
    return await load()
  } catch {
    return undefined
  }
}

export async function workspace(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [canUsers, canReadAll, canSettings, canRules, canAudit, canSequences, canRoles] = await Promise.all([
    ctx.can('base.user.read'),
    ctx.can('base.approval.read-all'),
    ctx.can('base.settings.manage'),
    ctx.can('base.approval-rule.manage'),
    ctx.can('base.audit.read'),
    ctx.can('base.sequence.manage'),
    ctx.can('base.role.read'),
  ])
  const canApprovals = await ctx.can('base.approval.read')
  const [users, toMe, allPending, modules, usd] = await Promise.all([
    optional(canUsers, () => ctx.queries.ask(ListUsers, {})),
    optional(canApprovals, () => ctx.queries.ask(ListApprovalRequests, { scope: 'to-me' })),
    optional(canReadAll, () => ctx.queries.ask(ListApprovalRequests, { scope: 'all', status: 'pending' })),
    optional(canSettings, () => ctx.queries.ask(ListModules, {})),
    optional(true, () => ctx.queries.ask(ListCurrencyRates, { currencyCode: 'USD' })),
  ])

  const today = istanbulToday(new Date())
  const lastTcmb = (usd ?? []).filter((r) => r.source === 'tcmb').reduce((max, r) => (r.date > max ? r.date : max), '')
  const ratesFresh = lastTcmb !== '' && lastTcmb >= previousBusinessDay(today)
  const ratesText = lastTcmb ? longDate(lastTcmb) : __('Alınmadı')

  const row = (r: ApprovalRequestDto) => ({
    ...r,
    amountText: money(r.amount, r.currency),
    badge: STATUS_BADGES[r.status],
    href: ctx.url('approvals.show', { id: r.id }),
  })
  // Kapatılan modül eksik sayılmaz; açık olup çalışmayan sayılır.
  const enabled = (modules ?? []).filter((m) => m.installState === 'ENABLED')
  const ready = enabled.filter((m) => m.state === 'READY').length

  return respond.view('base::workspace', {
    tiles: [
      ...(toMe
        ? [
            {
              title: __('Onayımı bekleyenler'),
              value: String(toMe.length),
              icon: 'ti ti-clipboard-check',
              highlight: toMe.length > 0,
              href: ctx.url('approvals.index'),
            },
          ]
        : []),
      ...(allPending
        ? [
            {
              title: __('Bekleyen onaylar (tümü)'),
              value: String(allPending.length),
              icon: 'ti ti-clock',
              href: `${ctx.url('approvals.index')}?scope=all`,
            },
          ]
        : []),
      ...(users
        ? [{ title: __('Etkin kullanıcı'), value: String(users.length), icon: 'ti ti-users', href: ctx.url('users.index') }]
        : []),
      {
        title: __('Son TCMB kuru'),
        value: ratesText,
        icon: 'ti ti-arrows-exchange',
        alert: !ratesFresh,
        href: ctx.url('currency-rates.index'),
      },
      ...(modules
        ? [
            {
              title: __('Çalışan modül'),
              value: `${ready}/${enabled.length}`,
              icon: 'ti ti-puzzle',
              alert: ready < enabled.length,
              href: ctx.url('modules.index'),
            },
          ]
        : []),
    ],
    ratesWarning: ratesFresh
      ? null
      : lastTcmb
        ? __('TCMB kuru en son {ratesText} tarihinde alındı. Kur alma işi hata vermiş olabilir; Döviz kurları ekranından elle alabilirsiniz.', { ratesText })
        : __('Henüz TCMB kuru alınmadı. Döviz kurları ekranından ilk kuru alın.'),
    pending: (toMe ?? []).slice(0, 10).map(row),
    canApprovals,
    links: {
      approvals: ctx.url('approvals.index'),
      groups: [
        {
          title: __('Kullanıcılar ve yetki'),
          links: [
            ...(canUsers ? [{ label: __('Kullanıcılar'), href: ctx.url('users.index') }] : []),
            ...(canRoles ? [{ label: __('Roller'), href: ctx.url('roles.index') }] : []),
            ...((await ctx.can('base.access.manage')) ? [{ label: __('Yetki yönetimi'), href: ctx.url('access.index') }] : []),
          ],
        },
        {
          title: __('Onay'),
          links: [
            ...(canApprovals ? [{ label: __('Onay talepleri'), href: ctx.url('approvals.index') }] : []),
            ...(canRules ? [{ label: __('Onay kuralları'), href: ctx.url('approval-rules.index') }] : []),
          ],
        },
        {
          title: __('Kurulum'),
          links: [
            ...(canSequences ? [{ label: __('Numara serileri'), href: ctx.url('sequences.index') }] : []),
            ...(canSettings
              ? [
                  { label: __('Şirket ayarları'), href: ctx.url('settings.index') },
                  { label: __('Modüller'), href: ctx.url('modules.index') },
                ]
              : []),
            ...(canAudit ? [{ label: __('Denetim kaydı'), href: ctx.url('audit.index') }] : []),
          ],
        },
      ].filter((g) => g.links.length > 0),
    },
  })
}
