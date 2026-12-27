/** YALNIZCA GELİŞTİRME: Modül Oluşturucu'nun çeviri ekranı (ADR-0064). Yazma builder_routes.ts'teki ortak önizleme yolundan geçer. */
import { join } from 'node:path'
import type { HttpContext } from '@adonisjs/core/http'
import { ServicesTokens } from '@atlas/core-services'
import { SOURCE_LOCALE, __, translateStored } from '@atlas/kernel'
import { moduleTranslations, platformLocales, TRANSLATIONS_FILE } from '@atlas/cli'
import { atlasApplication } from './atlas_state.ts'
import { HOME, locate, manifestOf, type Location } from './builder_places.ts'

export function translationEditor(ctx: HttpContext) {
  const id = String(ctx.params.module)
  const l = locate(id)
  if (!l) return ctx.response.status(404).send(__('Modül bulunamadı.'))
  const names = new Map(atlasApplication().container.resolve(ServicesTokens.Locales).choices().map((c) => [c.code, c.name]))
  return ctx.view.render('pages/builder/translations', {
    manifest: manifestOf(l, id),
    links: { home: HOME, back: `${HOME}/modules/${id}` },
    design: {
      module: id,
      source: translateStored(names.get(SOURCE_LOCALE) ?? SOURCE_LOCALE),
      locales: platformLocales().map((code) => ({ code, name: names.get(code) ?? code, texts: moduleTranslations(join(l.root, l.addons, id), code) })),
    },
  })
}

/** Yazılan çeviriler sunucu yeniden başlamadan görünür. Başka dosya da değiştiyse `false` döner. */
export function reloadTranslations(at: Location | undefined, module: string, paths: readonly string[]): boolean {
  if (at) atlasApplication().container.resolve(ServicesTokens.Translations).load(module, join(at.root, at.addons, module, 'i18n'))
  return paths.every((path) => TRANSLATIONS_FILE.test(path))
}
