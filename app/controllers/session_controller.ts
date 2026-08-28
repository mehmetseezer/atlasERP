import User from '#models/user'
import type { HttpContext } from '@adonisjs/core/http'
import audit from '../core/audit/audit_service.ts'

/**
 * SessionController handles user authentication and session management.
 */
export default class SessionController {
  /**
   * Display the login page
   */
  async create({ view }: HttpContext) {
    return view.render('pages/auth/login')
  }

  /**
   * Authenticate user credentials and create a new session
   */
  async store({ request, auth, response, session }: HttpContext) {
    const { email, password } = request.all()

    try {
      const user = await User.verifyCredentials(email, password)
      await auth.use('web').login(user)

      await audit.log({
        module: 'base',
        action: 'Kullanıcı Girişi',
        summary: `"${user.fullName || user.email}" sisteme başarıyla giriş yaptı.`,
        userId: user.id,
        author: user.fullName || user.email,
        entityType: 'user',
        entityId: user.id,
      })

      session.flash('success', `Hoş geldiniz, ${user.fullName || user.email}!`)
      return response.redirect().toPath('/')
    } catch {
      session.flash('error', 'Geçersiz e-posta adresi veya şifre girdiniz.')
      return response.redirect().back()
    }
  }

  /**
   * Log out the current user and destroy their session
   */
  async destroy({ auth, response, session }: HttpContext) {
    const user = auth.use('web').user

    if (user) {
      await audit.log({
        module: 'base',
        action: 'Kullanıcı Çıkışı',
        summary: `"${user.fullName || user.email}" oturumu sonlandırdı.`,
        userId: user.id,
        author: user.fullName || user.email,
        entityType: 'user',
        entityId: user.id,
      })
    }

    await auth.use('web').logout()
    session.flash('info', 'Oturumunuz başarıyla kapatıldı.')
    return response.redirect().toRoute('session.create')
  }
}
