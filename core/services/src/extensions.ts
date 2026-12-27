import { DomainError, ValidationError, type Principal, __ } from '@atlas/kernel'
import type { ExecutionContext } from '@atlas/core-kernel'
import type {
  ContributionOptions,
  Decision,
  DecisionPoint,
  ExtensionAccess,
  ExtensionContext,
  ExtensionPoint,
  PanelContribution,
  PanelSlot,
  ProviderPoint,
  QueryBus,
} from '@atlas/sdk'

interface Contribution {
  readonly owner: string
  readonly priority: number
  readonly handler: (input: unknown, ctx: ExtensionContext) => unknown
}

export interface PanelEntry {
  readonly owner: string
  readonly id: string
  readonly title: string
  readonly template: string
  readonly permission: string
  readonly order: number
  load(input: unknown, ctx: ExtensionContext): unknown
}

export interface LoadedPanel {
  readonly owner: string
  readonly id: string
  readonly title: string
  readonly template: string
  readonly data: Readonly<Record<string, unknown>>
}

const POINT_NAME = /^[a-z][a-z0-9_-]*\.[a-z0-9][a-z0-9_.-]*$/

/**
 * Genişleme noktası kaydı (PDF 11.2). Noktayı yalnızca sahibi bildirir ve çalıştırır; katkılar
 * herhangi bir modülden gelebilir (genellikle sahibe opsiyonel bağımlı modüller). Katkılar
 * çağıranın Execution Context'i ve transaction'ı içinde çalışır; hata fırlatan katkı işlemi durdurur.
 */
export class ExtensionRegistry {
  readonly #points = new Map<string, { owner: string; kind: ExtensionPoint['kind'] }>()
  readonly #contributions = new Map<string, Contribution[]>()
  readonly #panels = new Map<string, PanelEntry[]>()
  readonly #context: ExecutionContext

  constructor(options: { context: ExecutionContext }) {
    this.#context = options.context
  }

  declare(owner: string, point: ExtensionPoint): void {
    this.#assertName(point.name)
    if (!point.name.startsWith(`${owner}.`)) throw new ValidationError(__('Genişleme noktası modül önekiyle başlamalı: "{name}" ({owner})', { name: point.name, owner }))
    const existing = this.#points.get(point.name)
    if (existing) throw new ValidationError(__('Genişleme noktası "{name}" zaten "{owner}" tarafından bildirilmiş.', { name: point.name, owner: existing.owner }))
    this.#points.set(point.name, { owner, kind: point.kind })
  }

  contribute(owner: string, point: DecisionPoint<unknown> | ProviderPoint<unknown, unknown>, handler: Contribution['handler'], options: ContributionOptions = {}): void {
    this.#assertName(point.name)
    this.#assertKind(point)
    const list = this.#contributions.get(point.name) ?? []
    if (list.some((c) => c.owner === owner)) throw new ValidationError(__('"{owner}" "{name}" noktasına zaten katkı yapmış.', { owner, name: point.name }))
    list.push({ owner, priority: options.priority ?? 0, handler })
    list.sort((a, b) => b.priority - a.priority || (a.owner < b.owner ? -1 : 1))
    this.#contributions.set(point.name, list)
  }

  panel(owner: string, slot: PanelSlot<unknown>, contribution: PanelContribution<unknown>): void {
    this.#assertName(slot.name)
    this.#assertKind(slot)
    if (!/^[a-z][a-z0-9_-]*$/.test(contribution.id)) throw new ValidationError(__('Geçersiz panel kimliği: "{id}"', { id: contribution.id }))
    if (!contribution.template.startsWith(`${owner}::`)) {
      throw new ValidationError(__('Panel şablonu modülün kendi görünümü olmalı: "{template}" ({owner})', { template: contribution.template, owner }))
    }
    if (!contribution.permission) throw new ValidationError(__('Panel "{id}" bir izin bildirmeli.', { id: contribution.id }))
    const id = `${owner}.${contribution.id}`
    const list = this.#panels.get(slot.name) ?? []
    if (list.some((p) => p.id === id)) throw new ValidationError(__('Panel "{id}" "{name}" yuvasına zaten kayıtlı.', { id, name: slot.name }))
    list.push({
      owner,
      id,
      title: contribution.title,
      template: contribution.template,
      permission: contribution.permission,
      order: contribution.order ?? 100,
      load: contribution.load.bind(contribution) as PanelEntry['load'],
    })
    list.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
    this.#panels.set(slot.name, list)
  }

  removeOwner(owner: string): void {
    for (const [name, p] of this.#points) if (p.owner === owner) this.#points.delete(name)
    for (const [name, list] of this.#contributions) this.#contributions.set(name, list.filter((c) => c.owner !== owner))
    for (const [name, list] of this.#panels) this.#panels.set(name, list.filter((p) => p.owner !== owner))
  }

  /** Bildirilmiş noktalar ve katkı sayıları (operatör ve testler için). */
  points(): Array<{ name: string; owner: string; kind: string; contributors: string[] }> {
    return [...this.#points].map(([name, p]) => ({
      name,
      owner: p.owner,
      kind: p.kind,
      contributors: (p.kind === 'panel' ? (this.#panels.get(name) ?? []) : (this.#contributions.get(name) ?? [])).map((c) => c.owner),
    }))
  }

  /** Sahip modülün kendi noktalarını çalıştırma yüzeyi. */
  accessFor(owner: string, queries: QueryBus): ExtensionAccess {
    const ctx = (): ExtensionContext => ({
      companyId: this.#context.current()?.companyId,
      now: () => this.#context.now(),
      queries,
    })
    const own = (name: string) => {
      if (!name.startsWith(`${owner}.`)) throw new ValidationError(__('"{owner}" yalnızca kendi genişleme noktalarını çalıştırabilir: {name}', { owner, name }))
    }
    const check = async (point: DecisionPoint<unknown>, input: unknown): Promise<Decision> => {
      own(point.name)
      for (const c of this.#contributions.get(point.name) ?? []) {
        const decision = (await c.handler(input, ctx())) as Decision | undefined
        if (!decision || typeof decision.allow !== 'boolean') {
          throw new ValidationError(__('"{owner}" katkısı "{name}" için geçerli bir karar dönmedi.', { owner: c.owner, name: point.name }))
        }
        if (!decision.allow) return decision
      }
      return { allow: true }
    }
    return {
      check: check as ExtensionAccess['check'],
      require: (async (point: DecisionPoint<unknown>, input: unknown) => {
        const decision = await check(point, input)
        if (!decision.allow) throw new DomainError(decision.reason)
      }) as ExtensionAccess['require'],
      provide: (async (point: ProviderPoint<unknown, unknown>, input: unknown) => {
        own(point.name)
        for (const c of this.#contributions.get(point.name) ?? []) {
          const value = await c.handler(input, ctx())
          if (value !== undefined) return value
        }
        return undefined
      }) as ExtensionAccess['provide'],
      collect: (async (point: ProviderPoint<unknown, unknown>, input: unknown) => {
        own(point.name)
        const values: unknown[] = []
        for (const c of this.#contributions.get(point.name) ?? []) {
          const value = await c.handler(input, ctx())
          if (value !== undefined) values.push(value)
        }
        return values
      }) as ExtensionAccess['collect'],
    }
  }

  /**
   * Yuvaya katkı yapan panellerden kullanıcının görebildiklerini yükler. `can` yetki denetimidir;
   * yükleme hatası paneli gizler ve `onError` ile bildirilir (bir modülün hatası sayfayı bozmaz).
   */
  async loadPanels(
    slot: string,
    input: unknown,
    options: { principal: Principal | undefined; can: (p: Principal, permission: string) => Promise<boolean>; queries: QueryBus; onError?: (panel: string, error: unknown) => void }
  ): Promise<LoadedPanel[]> {
    const out: LoadedPanel[] = []
    if (!options.principal) return out
    const ctx: ExtensionContext = { companyId: this.#context.current()?.companyId, now: () => this.#context.now(), queries: options.queries }
    for (const p of this.#panels.get(slot) ?? []) {
      if (!(await options.can(options.principal, p.permission))) continue
      try {
        const data = (await p.load(input, ctx)) as Readonly<Record<string, unknown>> | undefined
        if (data !== undefined) out.push({ owner: p.owner, id: p.id, title: __(p.title), template: p.template, data })
      } catch (error) {
        options.onError?.(p.id, error)
      }
    }
    return out
  }

  #assertName(name: string): void {
    if (!POINT_NAME.test(name)) throw new ValidationError(__('Geçersiz genişleme noktası adı: "{name}"', { name }))
  }

  /** Sahip noktayı bildirdiyse türü uyuşmalı (sahip kurulu değilse katkı beklemede kalır). */
  #assertKind(point: ExtensionPoint): void {
    const declared = this.#points.get(point.name)
    if (declared && declared.kind !== point.kind) {
      throw new ValidationError(__('"{name}" bir {kind} noktası; {kind2} katkısı yapılamaz.', { name: point.name, kind: declared.kind, kind2: point.kind }))
    }
  }
}
