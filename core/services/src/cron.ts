import { ValidationError, __ } from '@atlas/kernel'

/** 5 alanlı cron ifadesi: dakika saat ayın-günü ay haftanın-günü (0 ve 7 = Pazar). */
export interface CronExpression {
  readonly source: string
  readonly minutes: ReadonlySet<number>
  readonly hours: ReadonlySet<number>
  readonly days: ReadonlySet<number>
  readonly months: ReadonlySet<number>
  readonly weekdays: ReadonlySet<number>
  readonly anyDay: boolean
  readonly anyWeekday: boolean
}

const RANGES: ReadonlyArray<[number, number]> = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
]

function field(text: string, [min, max]: [number, number], label: string): Set<number> {
  const out = new Set<number>()
  for (const part of text.split(',')) {
    const m = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part)
    if (!m) throw new ValidationError(__('Geçersiz cron {label} alanı: "{text}"', { label, text }))
    const step = m[4] ? Number(m[4]) : 1
    let from = min
    let to = max
    if (m[1] !== '*') {
      from = Number(m[2])
      to = m[3] !== undefined ? Number(m[3]) : m[4] ? max : from
    }
    if (step < 1 || from < min || to > max || from > to) throw new ValidationError(__('Geçersiz cron {label} alanı: "{text}"', { label, text }))
    for (let v = from; v <= to; v += step) out.add(v)
  }
  return out
}

export function parseCron(source: string): CronExpression {
  const parts = source.trim().split(/\s+/)
  if (parts.length !== 5) throw new ValidationError(__('Cron ifadesi 5 alan içermeli: "{source}"', { source }))
  const labels = [__('dakika'), __('saat'), __('gün'), __('ay'), __('haftanın günü')]
  const [minutes, hours, days, months, weekdays] = parts.map((p, i) => field(p, RANGES[i]!, labels[i]!))
  if (weekdays!.has(7)) weekdays!.add(0)
  return {
    source,
    minutes: minutes!,
    hours: hours!,
    days: days!,
    months: months!,
    weekdays: weekdays!,
    anyDay: parts[2] === '*',
    anyWeekday: parts[4] === '*',
  }
}

interface WallClock {
  minute: number
  hour: number
  day: number
  month: number
  weekday: number
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

function wallClock(fmt: Intl.DateTimeFormat, date: Date): WallClock {
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]))
  return {
    minute: Number(p.minute),
    hour: Number(p.hour) % 24,
    day: Number(p.day),
    month: Number(p.month),
    weekday: WEEKDAYS[p.weekday!]!,
  }
}

function matches(expr: CronExpression, w: WallClock): boolean {
  if (!expr.minutes.has(w.minute) || !expr.hours.has(w.hour) || !expr.months.has(w.month)) return false
  // Standart cron: gün ve haftanın günü ikisi de kısıtlıysa biri eşleşmesi yeterli.
  const day = expr.days.has(w.day)
  const weekday = expr.weekdays.has(w.weekday)
  if (expr.anyDay && expr.anyWeekday) return true
  if (expr.anyDay) return weekday
  if (expr.anyWeekday) return day
  return day || weekday
}

/** `after`dan sonraki (hariç) ilk eşleşen dakika; bir yıl içinde yoksa undefined. */
export function nextCronRun(expr: CronExpression, after: Date, timeZone = 'Europe/Istanbul'): Date | undefined {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    minute: 'numeric',
    hour: 'numeric',
    day: 'numeric',
    month: 'numeric',
    weekday: 'short',
    hourCycle: 'h23',
  })
  let t = Math.floor(after.getTime() / 60_000) * 60_000 + 60_000
  const limit = t + 366 * 24 * 60 * 60_000
  while (t <= limit) {
    const w = wallClock(fmt, new Date(t))
    if (!expr.months.has(w.month) || (!expr.anyDay && expr.anyWeekday && !expr.days.has(w.day))) {
      t += (60 - w.minute) * 60_000 // bir sonraki saate atla
      continue
    }
    if (!expr.hours.has(w.hour)) {
      t += (60 - w.minute) * 60_000
      continue
    }
    if (matches(expr, w)) return new Date(t)
    t += 60_000
  }
  return undefined
}
