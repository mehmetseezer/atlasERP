import type { ModuleManifest } from '@atlas/sdk'

/**
 * Modül sözleşme testi (Modül Kitapçığı 2: test katmanları; PDF 8.13 yetki matrisi). Modül
 * kayıtlarının manifestle tutarlı olduğunu tek çağrıda doğrular:
 * - her command/query ve route ya public'tir ya da manifestte bildirilmiş bir izin ister,
 * - manifestte yayımlanan her olayın şemalı bir yayımcı kaydı vardır,
 * - manifestte abone olunan her olayın bir tüketicisi vardır,
 * - kullanılmayan izinler uyarı olarak raporlanır.
 * Girdi yapısaldır: MessageBus.handlers(), EventRegistry.publishers()/subscribers() ve
 * PresentationRegistry.routes() çıktıları doğrudan verilebilir.
 */
export interface ContractSources {
  readonly manifest: ModuleManifest
  readonly handlers: ReadonlyArray<{ readonly name: string; readonly owner: string; readonly kind: string; readonly access: object }>
  readonly publishers: ReadonlyArray<{ readonly owner: string; readonly event: { readonly name: string }; readonly validate?: unknown }>
  readonly subscribers: ReadonlyArray<{ readonly owner: string; readonly name: string; readonly eventName: string }>
  readonly routes?: ReadonlyArray<{ readonly owner: string; readonly name: string; readonly definition: { readonly access: object } }>
}

export interface ContractReport {
  readonly module: string
  readonly errors: readonly string[]
  readonly warnings: readonly string[]
}

function permissionOf(access: object): string | undefined {
  return 'permission' in access && typeof access.permission === 'string' ? access.permission : undefined
}

export function checkModuleContracts(sources: ContractSources): ContractReport {
  const { manifest } = sources
  const id = manifest.id
  const errors: string[] = []
  const warnings: string[] = []
  const declared = new Set(manifest.permissions)
  const used = new Set<string>()

  const checkAccess = (what: string, access: object) => {
    const permission = permissionOf(access)
    if (permission === undefined) {
      if (!('public' in access) && !('publicLink' in access)) errors.push(`${what}: izin bildirmiyor ve public değil.`)
      return
    }
    used.add(permission)
    if (!declared.has(permission)) errors.push(`${what}: "${permission}" izni manifestte bildirilmemiş.`)
  }
  for (const h of sources.handlers.filter((x) => x.owner === id)) checkAccess(`${h.kind} ${h.name}`, h.access)
  for (const r of (sources.routes ?? []).filter((x) => x.owner === id)) checkAccess(`route ${r.name}`, r.definition.access)

  const publishers = sources.publishers.filter((p) => p.owner === id)
  for (const e of manifest.events.publishes) {
    const p = publishers.find((x) => x.event.name === e.name)
    if (!p) errors.push(`olay ${e.name}: manifestte yayımlanıyor ama yayımcı kaydı yok.`)
    else if (typeof p.validate !== 'function') errors.push(`olay ${e.name}: yayımcı şema doğrulaması (validate) bildirmiyor.`)
  }
  const subscribers = sources.subscribers.filter((s) => s.owner === id)
  for (const name of manifest.events.subscribes) {
    if (!subscribers.some((s) => s.eventName === name)) errors.push(`olay ${name}: manifestte abone olunuyor ama tüketici kaydı yok.`)
  }
  for (const p of declared) if (!used.has(p)) warnings.push(`izin ${p}: hiçbir command, query veya route kullanmıyor.`)
  return { module: id, errors, warnings }
}

/** checkModuleContracts hata bulursa tek mesajla fırlatır (test içinde kullanım için). */
export function assertModuleContracts(sources: ContractSources): ContractReport {
  const report = checkModuleContracts(sources)
  if (report.errors.length) throw new Error(`"${report.module}" sözleşme hataları:\n- ${report.errors.join('\n- ')}`)
  return report
}
