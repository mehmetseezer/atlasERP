/**
 * Profil resmi (ADR-0066). Kullanıcı kendi resmini Ayarlarım'dan yükler; resmi aynı şirketin üyeleri görür.
 *
 *   POST /account/photo          yükler ya da değiştirir
 *   POST /account/photo/remove   kaldırır
 *   GET  /account/photos/:user   küçük resim (WEBP)
 */
import router from '@adonisjs/core/services/router'
import type { Edge } from 'edge.js'
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { SecurityTokens } from '@atlas/core-security'
import { ServicesTokens } from '@atlas/core-services'
import { atlasApplication } from './atlas_state.ts'
import { attachment, readUploads, uploadMaxMb } from './module_routes.ts'
import { settingsPage } from './settings_routes.ts'
import { uploadRoutes } from './upload_routes.ts'

const photos = () => atlasApplication().container.resolve(ServicesTokens.UserPhotos)

/** `userPhoto(id)`: resmin adresi, yoksa boş. Adres resimle birlikte değiştiğinden önbellekteki eski resim gösterilmez. */
export function registerPhotoGlobals(edge: Edge): void {
  edge.global('uploadMaxMb', uploadMaxMb)
  edge.global('userPhoto', async (userId: string) => {
    const file = await photos().fileOf(userId)
    return file ? `/account/photos/${encodeURIComponent(userId)}?v=${file}` : ''
  })
}

export function registerPhotoRoutes(): void {
  uploadRoutes.push('/account/photo')
  router
    .post('/account/photo', async (ctx) => {
      if (!ctx.atlas.principal?.userId) return ctx.response.redirect().status(303).toPath('/')
      const { photo } = (await readUploads(ctx, 'documents')).files
      try {
        if (!photo) throw new ValidationError(__('Dosya seçin.'))
        if (photo.error) throw new ValidationError(photo.error)
        await photos().save({ name: photo.name, data: photo.bytes })
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error
        ctx.response.status(422)
        return ctx.view.render('pages/account/settings', settingsPage(ctx, error.message))
      }
      return ctx.response.redirect().status(303).toPath('/account/settings?saved=1')
    })
    .as('account.photo.save')

  router
    .post('/account/photo/remove', async (ctx) => {
      if (!ctx.atlas.principal?.userId) return ctx.response.redirect().status(303).toPath('/')
      await photos().remove()
      return ctx.response.redirect().status(303).toPath('/account/settings?saved=1')
    })
    .as('account.photo.remove')

  router
    .get('/account/photos/:user', async (ctx) => {
      const user = String(ctx.params.user)
      const { principal, companyId } = ctx.atlas
      const identity = atlasApplication().container.resolve(SecurityTokens.IdentityBridge)
      const visible = principal?.userId && (principal.userId === user || (companyId !== undefined && (await identity.isMember(user, companyId))))
      if (!visible) throw new NotFoundError(__('Profil resmi bulunamadı.'))
      const { mime, data } = await photos().read(user)
      return attachment(ctx, { filename: 'profil', contentType: mime, body: data, inline: true })
    })
    .as('account.photo')
}
