import { __ } from '@atlas/kernel'
import semver from 'semver'
import type { ModuleManifest } from '@atlas/sdk'

export interface ResolutionResult {
  /** Başlatma sırası (topolojik; eşit seviyede alfabetik). */
  readonly order: readonly string[]
  /** Çözümlenemeyen modüller ve nedenleri. */
  readonly failed: ReadonlyMap<string, string>
  /** Sıraya katılan optional bağımlılıklar: modül → mevcut optional bağımlılıklar. */
  readonly optionalEdges: ReadonlyMap<string, readonly string[]>
  readonly warnings: readonly string[]
}

/**
 * Resolver (PDF 5.2): required bağımlılıklardan yönlü graf çıkarır ve
 * topolojik sıralar. Eksik/uyumsuz/döngüsel bağımlılık modülü ve ona required
 * bağlı modülleri FAILED yapar. Mevcut optional bağımlılık sıraya katılır,
 * yoksa modül onsuz çalışır.
 */
export function resolveModules(candidates: ReadonlyMap<string, ModuleManifest>): ResolutionResult {
  const failed = new Map<string, string>()
  const warnings: string[] = []

  // 1) Eksik / uyumsuz required bağımlılıkları kaskad ile işaretle
  cascadeMissing(candidates, failed)

  // 2) Graf: required + (mevcut ve uyumlu) optional kenarlar
  const optionalEdges = new Map<string, string[]>()
  const edges = new Map<string, string[]>() // modül → bağımlılıkları
  for (const [id, manifest] of candidates) {
    if (failed.has(id)) continue
    const deps = Object.keys(manifest.dependencies.required)
    const optional: string[] = []
    for (const [dep, range] of Object.entries(manifest.dependencies.optional)) {
      const target = candidates.get(dep)
      if (!target || failed.has(dep)) continue
      if (!semver.satisfies(target.version, range)) {
        warnings.push(__('{id}: optional bağımlılık {dep}@{version} "{range}" aralığında değil; yok sayıldı', { id, dep, version: target.version, range }))
        continue
      }
      optional.push(dep)
    }
    optionalEdges.set(id, optional)
    edges.set(id, [...deps, ...optional])
  }

  // 3) Kahn; hazır kuyruk alfabetik
  const order = kahn(edges)

  // 4) Kalanlar döngü içinde veya döngüye bağlı
  const leftover = [...edges.keys()].filter((id) => !order.includes(id))
  if (leftover.length > 0) {
    for (const cycle of findCycles(edges, new Set(leftover))) {
      const path = [...cycle, cycle[0]].join(' → ')
      for (const id of cycle) failed.set(id, __('döngüsel bağımlılık: {path}', { path }))
    }
    for (const id of leftover) if (!failed.has(id)) failed.set(id, __('döngüsel bağımlılığa sahip bir modüle bağlı'))
    cascadeMissing(candidates, failed)
  }

  const finalOrder = order.filter((id) => !failed.has(id))
  return {
    order: finalOrder,
    failed,
    optionalEdges: new Map([...optionalEdges].filter(([id]) => !failed.has(id))),
    warnings,
  }
}

function cascadeMissing(candidates: ReadonlyMap<string, ModuleManifest>, failed: Map<string, string>): void {
  let changed = true
  while (changed) {
    changed = false
    for (const [id, manifest] of candidates) {
      if (failed.has(id)) continue
      for (const [dep, range] of Object.entries(manifest.dependencies.required)) {
        const target = candidates.get(dep)
        let reason: string | undefined
        if (!target) reason = __('eksik required bağımlılık: {dep}', { dep })
        else if (failed.has(dep)) reason = __('required bağımlılık başarısız: {dep}', { dep })
        else if (!semver.satisfies(target.version, range)) reason = __('sürüm uyumsuz: {dep}@{version}, beklenen {range}', { dep, version: target.version, range })
        if (reason) {
          failed.set(id, reason)
          changed = true
          break
        }
      }
    }
  }
}

function kahn(edges: ReadonlyMap<string, readonly string[]>): string[] {
  const remaining = new Map([...edges].map(([id, deps]) => [id, new Set(deps.filter((d) => edges.has(d)))]))
  const order: string[] = []
  for (;;) {
    const ready = [...remaining].filter(([, deps]) => deps.size === 0).map(([id]) => id).sort()
    if (ready.length === 0) break
    // Seviye seviye: aynı seviyedeki modüller alfabetik
    for (const id of ready) {
      order.push(id)
      remaining.delete(id)
    }
    for (const deps of remaining.values()) for (const id of ready) deps.delete(id)
  }
  return order
}

function findCycles(edges: ReadonlyMap<string, readonly string[]>, within: Set<string>): string[][] {
  const cycles: string[][] = []
  const inCycle = new Set<string>()
  for (const start of [...within].sort()) {
    if (inCycle.has(start)) continue
    const stack: string[] = []
    const onStack = new Set<string>()
    const visited = new Set<string>()
    const visit = (id: string): boolean => {
      visited.add(id)
      stack.push(id)
      onStack.add(id)
      for (const dep of [...(edges.get(id) ?? [])].sort()) {
        if (!within.has(dep)) continue
        if (onStack.has(dep)) {
          const cycle = stack.slice(stack.indexOf(dep))
          if (cycle.includes(start)) {
            cycles.push(cycle)
            cycle.forEach((c) => inCycle.add(c))
            return true
          }
        } else if (!visited.has(dep) && visit(dep)) return true
      }
      stack.pop()
      onStack.delete(id)
      return false
    }
    visit(start)
  }
  return cycles
}
