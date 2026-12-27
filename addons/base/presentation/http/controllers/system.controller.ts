import { __, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse, type SequenceReset } from '@atlas/sdk'
import {
  ChangeSequenceTemplate,
  GetCompanySettings,
  GetRestartStatus,
  ListModules,
  ListSequences,
  ListUsers,
  RestartApplication,
  SearchAuditLog,
  SetModuleEnabled,
  UpdateCompanySettings,
  type AuditEntryDto,
  type ModuleInfoDto,
  type SequenceDto,
  type SettingDto,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const saved = (ctx: HttpRequestContext, message: string) => (ctx.query.saved === '1' ? { saved: message } : {})

export const RESET_LABELS: Record<SequenceReset, string> = translated({
  yearly: 'Her yıl',
  monthly: 'Her ay',
  never: 'Sıfırlanmaz',
})

const STATE_LABELS: Record<string, { text: string; variant: string }> = translated({
  READY: { text: 'Çalışıyor', variant: 'success' },
  FAILED: { text: 'Hata', variant: 'danger' },
  DISABLED: { text: 'Kapalı', variant: 'neutral' },
  VALIDATED: { text: 'Kurulu değil', variant: 'neutral' },
  REGISTERED: { text: 'Kayıtlı', variant: 'info' },
  BOOTING: { text: 'Açılıyor', variant: 'info' },
})

const OUTCOME_LABELS: Record<string, { text: string; variant: string }> = translated({
  success: { text: 'Başarılı', variant: 'success' },
  denied: { text: 'Yetkisiz', variant: 'warning' },
  failed: { text: 'Hata', variant: 'danger' },
})

/** 2026-12-17T16:19:53.336Z → 17.12.2026 19:19:53 (İstanbul) */
const localTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('tr-TR', {
        timeZone: 'Europe/Istanbul',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '–'

const longDate = (ymd: string) => {
  const [y, m, d] = ymd.split('-')
  return `${d}.${m}.${y}`
}

// --- Numara serileri ------------------------------------------------------------------------

export async function sequences(ctx: HttpRequestContext): Promise<HttpResponse> {
  const list = await ctx.queries.ask(ListSequences, {})
  return respond.view('base::system/sequences/index', {
    sequences: list,
    resetLabels: RESET_LABELS,
    longDate,
    links: { show: (code: string) => ctx.url('sequences.show', { code }) },
  })
}

async function sequenceForm(
  ctx: HttpRequestContext,
  sequence: SequenceDto,
  values: { pattern: string; reset: string },
  extra: { failure?: FormFailure; saved?: string; appliesFrom?: string } = {},
  status?: number
): Promise<HttpResponse> {
  return respond.view(
    'base::system/sequences/form',
    {
      sequence,
      values,
      resetLabels: RESET_LABELS,
      resetOptions: Object.entries(RESET_LABELS).map(([value, label]) => ({ value, label })),
      longDate,
      ...extra,
      links: {
        index: ctx.url('sequences.index'),
        action: ctx.url('sequences.update', { code: sequence.code }),
      },
    },
    status
  )
}

async function findSequence(ctx: HttpRequestContext, code: string) {
  return (await ctx.queries.ask(ListSequences, {})).find((s) => s.code === code)
}

export async function sequenceShow(ctx: HttpRequestContext): Promise<HttpResponse> {
  const sequence = await findSequence(ctx, ctx.params.code!)
  if (!sequence) return respond.redirect(ctx.url('sequences.index'))
  const from = typeof ctx.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ctx.query.from) ? ctx.query.from : ''
  return sequenceForm(
    ctx,
    sequence,
    { pattern: sequence.pending?.pattern ?? sequence.pattern, reset: sequence.pending?.reset ?? sequence.reset },
    ctx.query.saved === '1'
      ? { saved: from ? __('Değişiklik {from} itibarıyla geçerli olacak.', { from: longDate(from) }) : __('Numara serisi kaydedildi.') }
      : {}
  )
}

export async function sequenceUpdate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const code = ctx.params.code!
  const values = { pattern: str(ctx.body.pattern), reset: str(ctx.body.reset) }
  try {
    const result = await ctx.commands.dispatch(ChangeSequenceTemplate, {
      code,
      pattern: values.pattern,
      reset: values.reset as SequenceReset,
    })
    const query = result.appliesFrom ? `?saved=1&from=${result.appliesFrom}` : '?saved=1'
    return respond.redirect(`${ctx.url('sequences.show', { code })}${query}`)
  } catch (error) {
    const sequence = await findSequence(ctx, code)
    if (!sequence) return respond.redirect(ctx.url('sequences.index'))
    return sequenceForm(ctx, sequence, values, { failure: formFailure(error) }, 422)
  }
}

// --- Şirket ayarları ------------------------------------------------------------------------

async function settingsView(
  ctx: HttpRequestContext,
  settings: SettingDto[],
  values: Record<string, string>,
  extra: { failure?: FormFailure; saved?: string } = {},
  status?: number
): Promise<HttpResponse> {
  const groups: Array<{ title: string; items: SettingDto[] }> = []
  for (const s of settings) {
    const group = groups.find((g) => g.title === s.group)
    if (group) group.items.push(s)
    else groups.push({ title: s.group, items: [s] })
  }
  return respond.view(
    'base::system/settings',
    {
      groups,
      values,
      changed: settings.filter((s) => !s.isDefault).length,
      optionLabel: (s: SettingDto, value: string) => s.options.find((o) => o.value === value)?.label ?? (value || '–'),
      ...extra,
      links: { action: ctx.url('settings.update') },
    },
    status
  )
}

export async function settings(ctx: HttpRequestContext): Promise<HttpResponse> {
  const list = await ctx.queries.ask(GetCompanySettings, {})
  return settingsView(
    ctx,
    list,
    Object.fromEntries(list.map((s) => [s.key, s.value])),
    saved(ctx, __('Şirket ayarları kaydedildi.'))
  )
}

export async function settingsUpdate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const list = await ctx.queries.ask(GetCompanySettings, {})
  // Form alan adlarında nokta kullanılmaz: documents.default_payment_term → documents__default_payment_term
  const values: Record<string, string> = {}
  for (const s of list) {
    const field = s.key.replace(/\./g, '__')
    values[s.key] = s.type === 'boolean' ? (ctx.body[field] === 'true' ? 'true' : 'false') : str(ctx.body[field])
  }
  try {
    await ctx.commands.dispatch(UpdateCompanySettings, { values })
    return respond.redirect(`${ctx.url('settings.index')}?saved=1`)
  } catch (error) {
    const failure = formFailure(error)
    const fields = Object.fromEntries(Object.entries(failure.fields).map(([k, v]) => [k.replace(/\./g, '__'), v]))
    return settingsView(ctx, list, values, { failure: { ...failure, fields } }, 422)
  }
}

// --- Modüller -------------------------------------------------------------------------------

const isOn = (m: ModuleInfoDto) => m.nextState === 'ENABLED'
const isPending = (m: ModuleInfoDto) => isOn(m) !== (m.installState === 'ENABLED')

function moduleRow(m: ModuleInfoDto, name: (id: string) => string) {
  const on = isOn(m)
  const others = (on ? m.closesWith : m.opensWith).map(name).join(', ')
  const badge = isPending(m)
    ? { text: on ? __('Açılacak') : __('Kapanacak'), variant: 'warning' }
    : !on && m.state !== 'FAILED'
      ? { text: m.nextState === 'DISABLED' ? __('Kapalı') : __('Kurulu değil'), variant: 'neutral' }
      : (STATE_LABELS[m.state] ?? { text: m.state, variant: 'neutral' })
  return {
    ...m,
    on,
    badge,
    needs: m.dependencies.map(name).join(', '),
    // Manifesti okunamayan modül açılamaz; açık olan hatalıysa da kapatılabilir.
    canToggle: on || m.state !== 'FAILED',
    confirm: on
      ? {
          title: __('{name} modülünü kapat', { name: m.name }),
          message: __('Bütün şirketlerde menüsü ve ekranları kalkar, verisi silinmez.{others}', { others: others ? __(' Bağlı olduğu için şunlar da kapanır: {others}.', { others }) : '' }),
        }
      : {
          title: __('{name} modülünü aç', { name: m.name }),
          message: __('Bütün şirketlerde kullanılabilir olur.{others}', { others: others ? __(' Gerekli olduğu için şunlar da açılır: {others}.', { others }) : '' }),
        },
  }
}

async function modulesView(ctx: HttpRequestContext, extra: { failure?: FormFailure; saved?: string } = {}, status?: number) {
  const [infos, restart, canManage] = await Promise.all([
    ctx.queries.ask(ListModules, {}),
    ctx.queries.ask(GetRestartStatus, {}),
    ctx.can('base.module.manage'),
  ])
  const names = new Map(infos.map((m) => [m.id, m.name]))
  const rows = infos
    .map((m) => moduleRow(m, (id) => names.get(id) ?? id))
    .sort((a, b) => Number(isPending(b)) - Number(isPending(a)) || Number(b.on) - Number(a.on) || a.name.localeCompare(b.name, 'tr'))
  return respond.view(
    'base::system/modules',
    {
      modules: rows,
      pending: rows.filter(isPending),
      running: infos.filter((m) => m.state === 'READY').length,
      failed: infos.filter((m) => m.state === 'FAILED').length,
      restart,
      canManage,
      localTime,
      ...extra,
      links: { toggle: (id: string) => ctx.url('modules.toggle', { id }), restart: ctx.url('modules.restart') },
    },
    status
  )
}

export const modules = (ctx: HttpRequestContext): Promise<HttpResponse> =>
  modulesView(ctx, ctx.query.restarted === '1' ? { saved: __('Sunucu yeniden başladı; modül değişiklikleri geçerli.') } : {})

export async function moduleToggle(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(SetModuleEnabled, { id: ctx.params.id!, enabled: ctx.body.enabled === 'true' })
    return respond.redirect(ctx.url('modules.index'))
  } catch (error) {
    return modulesView(ctx, { failure: formFailure(error) }, 422)
  }
}

export async function restart(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { startedAt } = await ctx.queries.ask(GetRestartStatus, {})
  try {
    await ctx.commands.dispatch(RestartApplication, {})
    return respond.redirect(`${ctx.url('modules.restarting')}?from=${encodeURIComponent(startedAt)}`)
  } catch (error) {
    return modulesView(ctx, { failure: formFailure(error) }, 422)
  }
}

export async function restarting(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { startedAt } = await ctx.queries.ask(GetRestartStatus, {})
  const from = str(ctx.query.from)
  const done = `${ctx.url('modules.index')}?restarted=1`
  if (from !== startedAt) return respond.redirect(done)
  return respond.view('base::system/restarting', {
    from,
    links: { index: ctx.url('modules.index'), status: ctx.url('modules.restart-status'), done },
  })
}

export async function restartStatus(ctx: HttpRequestContext): Promise<HttpResponse> {
  return respond.json(await ctx.queries.ask(GetRestartStatus, {}))
}

// --- Denetim kaydı --------------------------------------------------------------------------

export async function audit(ctx: HttpRequestContext): Promise<HttpResponse> {
  const q = ctx.query
  const pick = (k: string) => (typeof q[k] === 'string' && q[k] !== '' ? (q[k] as string) : undefined)
  const filter = {
    ...(pick('actorId') ? { actorId: pick('actorId')! } : {}),
    ...(pick('module') ? { module: pick('module')! } : {}),
    ...(pick('outcome') ? { outcome: pick('outcome') as 'success' | 'denied' | 'failed' } : {}),
    ...(pick('from') ? { from: pick('from')! } : {}),
    ...(pick('to') ? { to: pick('to')! } : {}),
  }
  const page = Math.max(1, Number(pick('page') ?? 1) || 1)
  let result: { entries: readonly AuditEntryDto[]; page: number; hasMore: boolean } = {
    entries: [],
    page,
    hasMore: false,
  }
  let failure: FormFailure | undefined
  try {
    result = await ctx.queries.ask(SearchAuditLog, { ...filter, page })
  } catch (error) {
    failure = formFailure(error)
  }
  const [users, mods] = await Promise.all([
    ctx.queries.ask(ListUsers, { includeInactive: true }).catch(() => []),
    ctx.queries.ask(ListModules, {}).catch(() => []),
  ])
  const pageUrl = (n: number) => {
    const params = new URLSearchParams({ ...filter, page: String(n) } as Record<string, string>)
    return `${ctx.url('audit.index')}?${params.toString()}`
  }
  return respond.view('base::system/audit', {
    entries: result.entries.map((e) => ({
      ...e,
      when: localTime(e.occurredAt),
      fact: JSON.stringify({
        title: e.action,
        items: [
          { label: __('Zaman'), value: localTime(e.occurredAt) },
          { label: __('Kullanıcı'), value: e.actorName },
          { label: __('Sonuç'), value: OUTCOME_LABELS[e.outcome]?.text ?? e.outcome },
          ...(e.resourceType ? [{ label: __('Kayıt'), value: `${e.resourceType} · ${e.resourceId ?? ''}` }] : []),
          ...(e.reason ? [{ label: __('Neden'), value: e.reason }] : []),
          ...(e.ip ? [{ label: __('IP'), value: e.ip }] : []),
          ...e.changes.map((c) => ({ label: c.field, value: `${c.before || '–'} → ${c.after || '–'}` })),
        ],
      }),
    })),
    page: result.page,
    hasMore: result.hasMore,
    prevUrl: result.page > 1 ? pageUrl(result.page - 1) : null,
    nextUrl: result.hasMore ? pageUrl(result.page + 1) : null,
    filter,
    failure,
    outcomeLabels: OUTCOME_LABELS,
    userOptions: [{ value: '', label: __('Hepsi') }, ...users.map((u) => ({ value: u.id, label: u.name }))],
    moduleOptions: [{ value: '', label: __('Hepsi') }, ...mods.map((m) => ({ value: m.id, label: m.name }))],
    outcomeOptions: [
      { value: '', label: __('Hepsi') },
      ...Object.entries(OUTCOME_LABELS).map(([value, o]) => ({ value, label: o.text })),
    ],
    links: { index: ctx.url('audit.index') },
  })
}
