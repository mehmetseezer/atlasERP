import type { Application, CreateApplicationOptions } from '../start/kernel.ts'

/**
 * AtlasProvider'ın açtığı Atlas uygulamasına süreç içi erişim. Config
 * dosyaları (örn. session store fabrikası) provider'dan önce yüklendiği için
 * uygulamaya bu tutucu üzerinden geç bağlanırlar.
 */
let current: Application | undefined

export function setAtlasApplication(app: Application | undefined): void {
  current = app
}

export function atlasApplication(): Application {
  if (!current) throw new Error('Atlas uygulaması henüz başlatılmadı (AtlasProvider).')
  return current
}

/** Testlerin Atlas uygulamasına bağımlılık vermesi için (örn. bellek içi kimlik/üyelik deposu). */
let options: Omit<CreateApplicationOptions, 'profile'> = {}

export function setAtlasApplicationOptions(next: Omit<CreateApplicationOptions, 'profile'>): void {
  options = next
}

export function atlasApplicationOptions(): Omit<CreateApplicationOptions, 'profile'> {
  return options
}
