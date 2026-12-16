/**
 * Süreç içi metrik kayıt defteri (PDF 3.6 observability, 7.7, 10.3 Operations).
 * Bağımlılıksızdır; Prometheus metin biçiminde dışa aktarılabilir. Dış bir
 * metrik sistemine geçişte yalnızca dışa aktarım adapter'ı değişir.
 */
export type Labels = Readonly<Record<string, string>>

export interface MetricSample {
  readonly name: string
  readonly type: 'counter' | 'gauge' | 'summary'
  readonly help: string
  readonly labels: Labels
  readonly value: number
  /** summary için */
  readonly count?: number
  readonly max?: number
}

const METRIC_NAME = /^[a-z_][a-z0-9_]*$/
const key = (labels: Labels) =>
  Object.keys(labels)
    .sort()
    .map((k) => `${k}=${labels[k]}`)
    .join(',')

export interface Counter {
  inc(labels?: Labels, by?: number): void
}

export interface Summary {
  observe(value: number, labels?: Labels): void
}

interface CounterEntry {
  kind: 'counter'
  help: string
  values: Map<string, { labels: Labels; value: number }>
}
interface GaugeEntry {
  kind: 'gauge'
  help: string
  collect: () => number | ReadonlyArray<{ labels: Labels; value: number }>
}
interface SummaryEntry {
  kind: 'summary'
  help: string
  values: Map<string, { labels: Labels; sum: number; count: number; max: number }>
}

export class Metrics {
  readonly #entries = new Map<string, CounterEntry | GaugeEntry | SummaryEntry>()

  counter(name: string, help: string): Counter {
    const entry = this.#entry(name, () => ({ kind: 'counter', help, values: new Map() }) as CounterEntry, 'counter')
    return {
      inc: (labels = {}, by = 1) => {
        const k = key(labels)
        const current = entry.values.get(k)
        if (current) current.value += by
        else entry.values.set(k, { labels: { ...labels }, value: by })
      },
    }
  }

  /** Okunduğu anda hesaplanan değer (örn. kuyruk derinliği). */
  gauge(name: string, help: string, collect: GaugeEntry['collect']): void {
    this.#entry(name, () => ({ kind: 'gauge', help, collect }) as GaugeEntry, 'gauge')
  }

  /** Süre/boyut gözlemleri: toplam, adet ve en büyük değer. */
  summary(name: string, help: string): Summary {
    const entry = this.#entry(name, () => ({ kind: 'summary', help, values: new Map() }) as SummaryEntry, 'summary')
    return {
      observe: (value, labels = {}) => {
        const k = key(labels)
        const current = entry.values.get(k)
        if (current) {
          current.sum += value
          current.count++
          current.max = Math.max(current.max, value)
        } else entry.values.set(k, { labels: { ...labels }, sum: value, count: 1, max: value })
      },
    }
  }

  snapshot(): MetricSample[] {
    const samples: MetricSample[] = []
    for (const [name, entry] of this.#entries) {
      if (entry.kind === 'counter') {
        for (const v of entry.values.values()) samples.push({ name, type: 'counter', help: entry.help, labels: v.labels, value: v.value })
      } else if (entry.kind === 'summary') {
        for (const v of entry.values.values()) {
          samples.push({ name, type: 'summary', help: entry.help, labels: v.labels, value: v.sum, count: v.count, max: v.max })
        }
      } else {
        let collected: ReturnType<GaugeEntry['collect']>
        try {
          collected = entry.collect()
        } catch {
          continue
        }
        const list = typeof collected === 'number' ? [{ labels: {}, value: collected }] : collected
        for (const v of list) samples.push({ name, type: 'gauge', help: entry.help, labels: v.labels, value: v.value })
      }
    }
    return samples
  }

  /** Prometheus metin biçimi (0.0.4). */
  toPrometheus(): string {
    const lines: string[] = []
    const seen = new Set<string>()
    const fmt = (labels: Labels) => {
      const parts = Object.keys(labels)
        .sort()
        .map((k) => `${k}="${String(labels[k]).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`)
      return parts.length ? `{${parts.join(',')}}` : ''
    }
    for (const s of this.snapshot()) {
      if (!seen.has(s.name)) {
        seen.add(s.name)
        lines.push(`# HELP ${s.name} ${s.help}`, `# TYPE ${s.name} ${s.type}`)
      }
      if (s.type === 'summary') {
        lines.push(`${s.name}_sum${fmt(s.labels)} ${s.value}`, `${s.name}_count${fmt(s.labels)} ${s.count}`)
      } else lines.push(`${s.name}${fmt(s.labels)} ${s.value}`)
    }
    return lines.join('\n') + '\n'
  }

  #entry<T extends CounterEntry | GaugeEntry | SummaryEntry>(name: string, create: () => T, kind: T['kind']): T {
    if (!METRIC_NAME.test(name)) throw new Error(`Geçersiz metrik adı: ${name}`)
    const existing = this.#entries.get(name)
    if (existing) {
      if (existing.kind !== kind) throw new Error(`Metrik "${name}" farklı türle kayıtlı.`)
      return existing as T
    }
    const entry = create()
    this.#entries.set(name, entry)
    return entry
  }
}
