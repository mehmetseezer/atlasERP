import type { HttpContext } from '@adonisjs/core/http'
import CrmStage from '../models/crm_stage.ts'
import CrmLostReason from '../models/crm_lost_reason.ts'
import crmService from '../services/crm_service.ts'
import { DEFAULT_CRM_CONFIG } from '../constants.ts'

function slugifyStage(name: string): string {
  return name
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .substring(0, 40)
}

export default class CrmSettingsController {
  async index({ view }: HttpContext) {
    const [stages, lostReasons] = await Promise.all([
      crmService.getActiveStages(),
      crmService.getActiveLostReasons(),
    ])

    return view.render('crm::settings', {
      config: DEFAULT_CRM_CONFIG,
      stages,
      lostReasons,
    })
  }

  async update({ response, session }: HttpContext) {
    session.flash('success', 'CRM yapılandırma ayarları kaydedildi.')
    return response.redirect('/crm/settings')
  }

  async storeStage({ request, response, session }: HttpContext) {
    const name = String(request.input('name', '')).trim()
    if (!name) {
      session.flash('error', 'Aşama adı zorunludur.')
      return response.redirect('/crm/settings')
    }

    const baseSlug = slugifyStage(name) || `stage_${Date.now()}`
    const exists = await CrmStage.findBy('slug', baseSlug)
    const slug = exists ? `${baseSlug}_${Date.now().toString().slice(-3)}` : baseSlug

    const sequence = Number(request.input('sequence')) || 25
    const defaultProbability = Math.min(
      100,
      Math.max(0, Number(request.input('default_probability')) || 50)
    )
    const colorToken = String(request.input('color_token', 'brand')).trim() || 'brand'

    await CrmStage.create({
      slug,
      name,
      sequence,
      defaultProbability,
      colorToken,
      isWon: false,
      isLost: false,
      isActive: true,
    })

    session.flash('success', `"${name}" aşaması satış hunisine eklendi.`)
    return response.redirect('/crm/settings')
  }

  async destroyStage({ params, response, session }: HttpContext) {
    const stage = await CrmStage.find(params.id)
    if (!stage) {
      session.flash('error', 'Aşama bulunamadı.')
      return response.redirect('/crm/settings')
    }
    if (stage.isWon || stage.isLost || stage.slug === 'new') {
      session.flash(
        'error',
        'Sistem çekirdek aşamaları (Yeni Talep, Kazanıldı, Kaybedildi) silinemez.'
      )
      return response.redirect('/crm/settings')
    }
    stage.isActive = false
    await stage.save()
    session.flash('success', `"${stage.name}" aşaması devre dışı bırakıldı.`)
    return response.redirect('/crm/settings')
  }

  async storeLostReason({ request, response, session }: HttpContext) {
    const name = String(request.input('name', '')).trim()
    if (!name) {
      session.flash('error', 'Kayıp nedeni adı zorunludur.')
      return response.redirect('/crm/settings')
    }

    const code = slugifyStage(name) || `reason_${Date.now()}`
    await CrmLostReason.create({
      code: `${code}_${Date.now().toString().slice(-3)}`,
      name,
      isActive: true,
    })

    session.flash('success', `"${name}" kayıp nedeni eklendi.`)
    return response.redirect('/crm/settings')
  }

  async destroyLostReason({ params, response, session }: HttpContext) {
    const reason = await CrmLostReason.find(params.id)
    if (reason) {
      reason.isActive = false
      await reason.save()
      session.flash('success', `"${reason.name}" kayıp nedeni kaldırıldı.`)
    }
    return response.redirect('/crm/settings')
  }
}
