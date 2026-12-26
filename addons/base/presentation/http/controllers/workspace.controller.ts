/**
 * Sistem yönetimi çalışma alanı (Modül Kitapçığı base, "Ekranlar ve menü"): kullanıcı sayısı,
 * bekleyen onaylar, kur güncelleme durumu ve kurulu modüller. Kullanıcı yalnızca izni olan
 * kutucukları görür; izin denetimi sorguların kendisinde de yapılır.
 */
import { respond, workspaceList, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ListApprovalRequests,
  ListCurrencyRates,
  ListModules,
  ListUsers,
  type ApprovalRequestDto,
} from '../../../contracts/index.ts'
import { money } from './approval.controller.ts'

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
  const ratesText = lastTcmb ? longDate(lastTcmb) : 'Alınmadı'

  const row = (r: ApprovalRequestDto) => ({
    href: ctx.url('approvals.show', { id: r.id }),
    cells: [r.no, r.title, money(r.amount, r.currency), `${r.step}/${r.stepCount}`, r.requestedByName],
  })
  // Kapatılan modül eksik sayılmaz; açık olup çalışmayan sayılır.
  const enabled = (modules ?? []).filter((m) => m.installState === 'ENABLED')
  const ready = enabled.filter((m) => m.state === 'READY').length

  const ratesWarning = ratesFresh
    ? null
    : lastTcmb
      ? `TCMB kuru en son ${ratesText} tarihinde alındı. Kur alma işi hata vermiş olabilir; Döviz kurları ekranından elle alabilirsiniz.`
      : 'Henüz TCMB kuru alınmadı. Döviz kurları ekranından ilk kuru alın.'
  return respond.view('base::workspace', {
    workspace: {
      title: 'Sistem yönetimi',
      alerts: ratesWarning ? [ratesWarning] : [],
      tiles: [
        ...(toMe
          ? [
              {
                title: 'Onayımı bekleyenler',
                value: String(toMe.length),
                icon: 'ti ti-clipboard-check',
                highlight: toMe.length > 0,
                href: '#approvals',
              },
            ]
          : []),
        ...(allPending
          ? [
              {
                title: 'Bekleyen onaylar (tümü)',
                value: String(allPending.length),
                icon: 'ti ti-clock',
                href: `${ctx.url('approvals.index')}?scope=all`,
              },
            ]
          : []),
        ...(users
          ? [{ title: 'Etkin kullanıcı', value: String(users.length), icon: 'ti ti-users', href: ctx.url('users.index') }]
          : []),
        {
          title: 'Son TCMB kuru',
          value: ratesText,
          icon: 'ti ti-arrows-exchange',
          alert: !ratesFresh,
          href: ctx.url('currency-rates.index'),
        },
        ...(modules
          ? [
              {
                title: 'Çalışan modül',
                value: `${ready}/${enabled.length}`,
                icon: 'ti ti-puzzle',
                alert: ready < enabled.length,
                href: ctx.url('modules.index'),
              },
            ]
          : []),
      ],
      lists: canApprovals
        ? [
            workspaceList('approvals', 'Onayımı bekleyenler', ['Talep no', 'Açıklama', '#Tutar', 'Adım', 'Talep eden'], toMe ?? [], row, {
              more: ctx.url('approvals.index'),
              empty: 'Onayınızı bekleyen talep yok. Bir belge onayınıza düştüğünde burada görünür.',
            }),
          ]
        : [],
      links: [
        {
          title: 'Kullanıcılar ve yetki',
          links: [
            ...(canUsers ? [{ label: 'Kullanıcılar', href: ctx.url('users.index') }] : []),
            ...(canRoles ? [{ label: 'Roller', href: ctx.url('roles.index') }] : []),
            ...((await ctx.can('base.access.manage')) ? [{ label: 'Yetki yönetimi', href: ctx.url('access.index') }] : []),
          ],
        },
        {
          title: 'Onay',
          links: [
            ...(canApprovals ? [{ label: 'Onay talepleri', href: ctx.url('approvals.index') }] : []),
            ...(canRules ? [{ label: 'Onay kuralları', href: ctx.url('approval-rules.index') }] : []),
          ],
        },
        {
          title: 'Kurulum',
          links: [
            ...(canSequences ? [{ label: 'Numara serileri', href: ctx.url('sequences.index') }] : []),
            ...(canSettings
              ? [
                  { label: 'Şirket ayarları', href: ctx.url('settings.index') },
                  { label: 'Modüller', href: ctx.url('modules.index') },
                ]
              : []),
            ...(canAudit ? [{ label: 'Denetim kaydı', href: ctx.url('audit.index') }] : []),
          ],
        },
      ].filter((g) => g.links.length > 0),
    },
  })
}
