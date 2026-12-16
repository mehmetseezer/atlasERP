import type { Application, CreateApplicationOptions } from '../start/kernel.ts'

/**
 * AtlasProvider'ın açtığı Atlas uygulamasına süreç içi erişim. Config
 * dosyaları (örn. session store fabrikası) provider'dan önce yüklendiği için
 * uygulamaya bu tutucu üzerinden geç bağlanırlar.
 *
 * Durum globalThis üzerinde tutulur: AdonisJS config/preload dosyalarını
 * kendi import yoluyla yükler; test çalıştırıcısı gibi farklı bir modül
 * yükleyicisi aynı dosyanın ikinci bir kopyasını oluştursa bile tek durum kalır.
 */
interface AtlasState {
  app: Application | undefined
  options: Omit<CreateApplicationOptions, 'profile'>
}

const KEY = Symbol.for('atlas.http.state')
const state: AtlasState = ((globalThis as Record<symbol, unknown>)[KEY] as AtlasState | undefined) ??
  ((globalThis as Record<symbol, unknown>)[KEY] = { app: undefined, options: {} } satisfies AtlasState) as AtlasState

export function setAtlasApplication(app: Application | undefined): void {
  state.app = app
}

export function atlasApplication(): Application {
  if (!state.app) throw new Error('Atlas uygulaması henüz başlatılmadı (AtlasProvider).')
  return state.app
}

/** Testlerin Atlas uygulamasına bağımlılık vermesi için (örn. bellek içi kimlik/üyelik deposu). */
export function setAtlasApplicationOptions(next: Omit<CreateApplicationOptions, 'profile'>): void {
  state.options = next
}

export function atlasApplicationOptions(): Omit<CreateApplicationOptions, 'profile'> {
  return state.options
}
