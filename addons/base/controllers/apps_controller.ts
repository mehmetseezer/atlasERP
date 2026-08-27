import type { HttpContext } from '@adonisjs/core/http'

export default class AppsController {
  async index({ view }: HttpContext) {
    return view.render('base::apps')
  }
}
