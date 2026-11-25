import User from '#models/user'
import { signupValidator } from '#validators/user'
import type { HttpContext } from '@adonisjs/core/http'
import audit from '../core/audit/audit_service.ts'

/**
 * NewAccountController handles user registration.
 */
export default class NewAccountController {
  /**
   * Display the signup page
   */
  async create({ view }: HttpContext) {
    return view.render('pages/auth/signup')
  }

  /**
   * Create a new user account and authenticate the user
   */
  async store({ request, response, auth, session }: HttpContext) {
    const payload = await request.validateUsing(signupValidator)
    const user = await User.create({ ...payload })

    await auth.use('web').login(user)

    await audit.log({
      module: 'base',
      action: 'Kullanıcı Kaydı',
      summary: `"${user.fullName || user.email}" sisteme yeni hesap oluşturdu.`,
      userId: user.id,
      author: user.fullName || user.email,
      entityType: 'user',
      entityId: user.id,
    })

    session.flash(
      'success',
      `Hesabınız başarıyla oluşturuldu, hoş geldiniz ${user.fullName || user.email}!`
    )
    return response.redirect('/')
  }
}
