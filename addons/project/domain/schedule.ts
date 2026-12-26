/** Görev bağımlılığı (bitişten başlangıca): döngü denetimi, ihlal ve planın ileri kaydırılması. */
import { addDays } from './time.ts'

export interface Link {
  readonly from: string
  readonly to: string
  /** Öncül bittikten sonra beklenecek gün */
  readonly lagDays: number
}
export interface Planned {
  readonly id: string
  readonly start: string | null
  readonly end: string | null
}

/** `to` görevinden ilerleyerek `from` görevine dönülüyorsa yeni bağ döngü kurar. */
export function closesLoop(links: readonly Link[], from: string, to: string): boolean {
  const seen = new Set<string>()
  const queue = [to]
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (id === from) return true
    if (seen.has(id)) continue
    seen.add(id)
    queue.push(...links.filter((l) => l.from === id).map((l) => l.to))
  }
  return false
}

const startOf = (t: Planned) => t.start ?? t.end
const endOf = (t: Planned) => t.end ?? t.start
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

/** Ardılın en erken başlayabileceği gün: öncülün bitişinin ertesi günü + bekleme. */
const earliest = (from: Planned, lagDays: number) => (endOf(from) ? addDays(endOf(from)!, lagDays + 1) : null)

export function isLate(link: Link, from: Planned, to: Planned): boolean {
  const need = earliest(from, link.lagDays)
  const start = startOf(to)
  return !!need && !!start && start < need
}

/**
 * Öncülü bitmeden başlayan ardılları, süreleri korunarak ileri taşır; geriye çekmez. `fixed` görevler (bitenler)
 * yerinde kalır. Döngü yoksa her görev, bütün öncülleri yerleştikten sonra bir kez hesaplanır.
 */
export function shiftPlan(tasks: readonly Planned[], links: readonly Link[], fixed: ReadonlySet<string> = new Set()): Planned[] {
  const plan = new Map(tasks.map((t) => [t.id, t]))
  const waiting = new Map(tasks.map((t) => [t.id, links.filter((l) => l.to === t.id && plan.has(l.from)).length]))
  const ready = tasks.filter((t) => waiting.get(t.id) === 0).map((t) => t.id)
  for (let id = ready.shift(); id !== undefined; id = ready.shift()) {
    for (const link of links.filter((l) => l.from === id && plan.has(l.to))) {
      const task = plan.get(link.to)!
      if (!fixed.has(task.id) && isLate(link, plan.get(id)!, task)) {
        const by = days(startOf(task)!, earliest(plan.get(id)!, link.lagDays)!)
        plan.set(task.id, { id: task.id, start: task.start && addDays(task.start, by), end: task.end && addDays(task.end, by) })
      }
      const left = waiting.get(task.id)! - 1
      waiting.set(task.id, left)
      if (left === 0) ready.push(task.id)
    }
  }
  const before = new Map(tasks.map((t) => [t.id, t]))
  return [...plan.values()].filter((t) => t.start !== before.get(t.id)!.start || t.end !== before.get(t.id)!.end)
}
