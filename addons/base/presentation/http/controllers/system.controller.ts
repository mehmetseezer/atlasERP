import { respond, type HttpRequestContext, type HttpResponse, type SequenceReset } from '@atlas/sdk'
import {
  ChangeSequenceTemplate,
  GetCompanySettings,
  ListModules,
  ListSequences,
  ListUsers,
  SearchAuditLog,
  UpdateCompanySettings,
  type AuditEntryDto,
  type SequenceDto,
  type SettingDto,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const saved = (ctx: HttpRequestContext, message: string) => (ctx.query.saved === '1' ? { saved: message } : {})

export const RESET_LABELS: Record<SequenceReset, string> = {
  yearly: 'Her yıl',
  monthly: 'Her ay',
  never: 'Sıfırlanmaz',
}

const STATE_LABELS: Record<string, { text: string; variant: string }> = {
  READY: { text: 'Çalışıyor', variant: 'success' },
  FAILED: { text: 'Hata', variant: 'danger' },
  DISABLED: { text: 'Kapalı', variant: 'neutral' },
  VALIDATED: { text: 'Kurulu değil', variant: 'neutral' },
  REGISTERED: { text: 'Kayıtlı', variant: 'info' },
  BOOTING: { text: 'Açılıyor', variant: 'info' },
}

const INSTALL_LABELS: Record<string, string> = {
  NOT_INSTALLED: 'Kurulu değil',
  INSTALLED: 'Kurulu',
  ENABLED: 'Etkin',
  DISABLED: 'Kapalı',
  UNINSTALLED: 'Kaldırıldı',
}

const OUTCOME_LABELS: Record<string, { text: string; variant: string }> = {
  success: { text: 'Başarılı', variant: 'success' },
  denied: { text: 'Yetkisiz', variant: 'warning' },
  failed: { text: 'Hata', variant: 'danger' },
}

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
      ? { saved: from ? `Değişiklik ${longDate(from)} itibarıyla geçerli olacak.` : 'Numara serisi kaydedildi.' }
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
    saved(ctx, 'Şirket ayarları kaydedildi.')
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

export async function modules(ctx: HttpRequestContext): Promise<HttpResponse> {
  const list = await ctx.queries.ask(ListModules, {})
  return respond.view('base::system/modules', {
    modules: list,
    stateLabels: STATE_LABELS,
    installLabels: INSTALL_LABELS,
    localTime,
    failed: list.filter((m) => m.state === 'FAILED').length,
  })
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
          { label: 'Zaman', value: localTime(e.occurredAt) },
          { label: 'Kullanıcı', value: e.actorName },
          { label: 'Sonuç', value: OUTCOME_LABELS[e.outcome]?.text ?? e.outcome },
          ...(e.resourceType ? [{ label: 'Kayıt', value: `${e.resourceType} · ${e.resourceId ?? ''}` }] : []),
          ...(e.reason ? [{ label: 'Neden', value: e.reason }] : []),
          ...(e.ip ? [{ label: 'IP', value: e.ip }] : []),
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
    userOptions: [{ value: '', label: 'Hepsi' }, ...users.map((u) => ({ value: u.id, label: u.name }))],
    moduleOptions: [{ value: '', label: 'Hepsi' }, ...mods.map((m) => ({ value: m.id, label: m.name }))],
    outcomeOptions: [
      { value: '', label: 'Hepsi' },
      ...Object.entries(OUTCOME_LABELS).map(([value, o]) => ({ value, label: o.text })),
    ],
    links: { index: ctx.url('audit.index') },
  })
}
