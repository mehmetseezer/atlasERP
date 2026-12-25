/**
 * Durum makinesinin ekrandaki karşılığı (Modül Kitapçığı 02, kural 6): kimlik bandındaki süreç
 * adımları ve durum rozetinin rengi. Kayıt yalnızca bugünkü durumunu bilir; geçmişini iddia eden
 * bir adım ancak o duruma başka yoldan gelinemiyorsa "tamamlandı" görünür.
 */
export const STATE_TONES = ['neutral', 'info', 'success', 'warning', 'danger'] as const
export type StateTone = (typeof STATE_TONES)[number]

export interface ProcessMachine {
  readonly initial: string
  readonly states: ReadonlyArray<{
    readonly id: string
    readonly label: string
    /** Rozet rengi; verilmezse neutral */
    readonly tone?: StateTone
    /** Yan durum (iptal, ret, beklemede): kayıt o durumda değilse adımlarda görünmez */
    readonly aside?: boolean
  }>
  readonly transitions: ReadonlyArray<{ readonly from: readonly string[]; readonly to: string }>
}

export interface ProcessStep {
  readonly label: string
  readonly state: 'done' | 'current' | 'todo'
}

export const stateTone = (machine: ProcessMachine, status: string): StateTone =>
  machine.states.find((s) => s.id === status)?.tone ?? 'neutral'

/** `start` durumundan, `without` durumuna uğramadan varılabilen durumlar */
function reach(edges: ReadonlyArray<readonly [string, string]>, start: string, without?: string): Set<string> {
  const seen = new Set(start === without ? [] : [start])
  for (const at of seen) for (const [from, to] of edges) if (from === at && to !== without) seen.add(to)
  return seen
}

/** İşi bitmemiş durumlar: ileri bir duruma geçebilen her durum. Bitmiş kayıt en çok geri açılabilir. */
export function openStates<S extends string>(machine: {
  readonly states: ReadonlyArray<{ readonly id: S }>
  readonly transitions: ReadonlyArray<{ readonly from: readonly S[]; readonly to: S }>
}): S[] {
  const order = machine.states.map((s) => s.id)
  return order.filter((id, i) => machine.transitions.some((t) => t.from.includes(id) && order.indexOf(t.to) > i))
}

export function processSteps(machine: ProcessMachine, status: string): ProcessStep[] {
  const { states, initial } = machine
  const current = states.findIndex((s) => s.id === status)
  const edges = machine.transitions.flatMap((t) => t.from.map((from) => [from, t.to] as const))
  // Onay bekleme durumuna düğme değil onay motoru geçirir: tanımda kendinden önceki durumdan gelinir.
  states.forEach((s, i) => {
    if (i > 0 && !edges.some(([from, to]) => to === s.id && from !== s.id)) edges.push([states[i - 1]!.id, s.id])
  })
  const ahead = reach(edges, status)
  return states.flatMap((s, i): ProcessStep[] => {
    if (i === current) return [{ label: s.label, state: 'current' }]
    if (i < current) return reach(edges, initial, s.id).has(status) ? [] : [{ label: s.label, state: 'done' }]
    return !s.aside && (current < 0 || ahead.has(s.id)) ? [{ label: s.label, state: 'todo' }] : []
  })
}
