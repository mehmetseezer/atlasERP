import type { HttpContext } from '@adonisjs/core/http'
import discussService from '../services/discuss_service.ts'

export default class DiscussController {
  /**
   * 💬 Tam Ekran Şirket İçi Mesajlaşma Sayfası (Microsoft Teams / Fluent 2)
   */
  async index({ view, auth, request }: HttpContext) {
    const user = auth.user!
    const workspace = await discussService.getWorkspaceForUser(user.id)
    const requestedChannelId = Number(request.input('channel')) || workspace.channels[0]?.id || null

    return view.render('discuss::index', {
      workspace,
      initialChannelId: requestedChannelId,
      currentUser: {
        id: user.id,
        name: user.fullName || user.email,
      },
    })
  }

  /**
   * ⚙️ Mesajlaşma Modülü Ayarları
   */
  async settings({ view }: HttpContext) {
    return view.render('discuss::settings')
  }

  /**
   * 📡 JSON Bootstrap (Yüzer Popup + Tam Ekran Ortak API)
   */
  async bootstrap({ auth, response }: HttpContext) {
    const user = auth.user!
    const workspace = await discussService.getWorkspaceForUser(user.id)
    return response.json({
      currentUser: {
        id: user.id,
        name: user.fullName || user.email,
      },
      ...workspace,
    })
  }

  /**
   * 📨 Kanal Mesajlarını Getir (Incremental Polling Destekli)
   */
  async messages({ params, request, auth, response }: HttpContext) {
    const user = auth.user!
    const channelId = Number(params.id)
    const afterId = Number(request.input('after_id')) || 0

    const channel = await discussService.canAccessChannel(channelId, user.id)
    if (!channel) {
      return response.status(404).json({ error: 'Kanal bulunamadı veya erişim yetkiniz yok.' })
    }

    const messages = await discussService.getMessages(channel.id, user.id, afterId)
    return response.json({ channelId: channel.id, messages })
  }

  /**
   * ✉️ Mesaj Gönder
   */
  async send({ params, request, auth, response }: HttpContext) {
    const user = auth.user!
    const channelId = Number(params.id)
    const body = String(request.input('body') || '').trim()

    const channel = await discussService.canAccessChannel(channelId, user.id)
    if (!channel) {
      return response.status(404).json({ error: 'Kanal bulunamadı.' })
    }
    if (!body) {
      return response.status(422).json({ error: 'Mesaj boş olamaz.' })
    }

    const message = await discussService.sendMessage({
      channelId: channel.id,
      senderId: user.id,
      senderName: user.fullName || user.email,
      body,
    })

    return response.status(201).json({ message })
  }

  /**
   * ➕ Yeni Kanal Oluştur
   */
  async createChannel({ request, auth, response }: HttpContext) {
    const user = auth.user!
    const name = String(request.input('name') || '').trim()
    const description = String(request.input('description') || '').trim()

    if (!name) {
      return response.status(422).json({ error: 'Kanal adı zorunludur.' })
    }

    const channel = await discussService.createChannel({
      name,
      description,
      createdBy: user.id,
    })

    return response.status(201).json({
      channel: {
        id: channel.id,
        name: channel.name,
        slug: channel.slug,
        type: channel.type,
        description: channel.description,
        unreadCount: 0,
      },
    })
  }

  /**
   * 👤 Çalışma Arkadaşıyla Birebir Sohbet (DM) Başlat / Aç
   */
  async openDirect({ request, auth, response }: HttpContext) {
    const user = auth.user!
    const peerUserId = Number(request.input('user_id'))
    if (!peerUserId || peerUserId === user.id) {
      return response.status(422).json({ error: 'Geçerli bir kullanıcı seçin.' })
    }

    const channel = await discussService.getOrCreateDirectChannel(user.id, peerUserId)
    return response.json({ channelId: channel.id })
  }

  /**
   * 📦 Sohbeti Arşivle / Arşivden Çıkar (Kullanıcı Bazlı)
   */
  async toggleArchive({ params, auth, response }: HttpContext) {
    const user = auth.user!
    const channelId = Number(params.id)
    const channel = await discussService.canAccessChannel(channelId, user.id)
    if (!channel) return response.status(404).json({ error: 'Kanal bulunamadı.' })
    const isArchived = await discussService.toggleArchive(channel.id, user.id)
    return response.json({ channelId: channel.id, isArchived })
  }

  /**
   * 📌 Sohbeti Yukarı Sabitle / Kaldır (Kullanıcı Bazlı)
   */
  async togglePin({ params, auth, response }: HttpContext) {
    const user = auth.user!
    const channelId = Number(params.id)
    const channel = await discussService.canAccessChannel(channelId, user.id)
    if (!channel) return response.status(404).json({ error: 'Kanal bulunamadı.' })
    const isPinned = await discussService.togglePin(channel.id, user.id)
    return response.json({ channelId: channel.id, isPinned })
  }

  /**
   * 🗑️ Sohbeti Kullanıcı İçin Sil / Temizle
   */
  async deleteConversation({ params, auth, response }: HttpContext) {
    const user = auth.user!
    const channelId = Number(params.id)
    const channel = await discussService.canAccessChannel(channelId, user.id)
    if (!channel) return response.status(404).json({ error: 'Kanal bulunamadı.' })
    await discussService.deleteConversationForUser(channel.id, user.id)
    return response.json({ success: true, channelId: channel.id })
  }

  /**
   * 🗑️ Kendi Gönderdiği Mesajı Sil
   */
  async deleteMessage({ params, auth, response }: HttpContext) {
    const user = auth.user!
    const ok = await discussService.deleteMessage(Number(params.msgId), user.id)
    if (!ok)
      return response.status(403).json({ error: 'Yalnızca kendi mesajlarınızı silebilirsiniz.' })
    return response.json({ success: true, messageId: Number(params.msgId) })
  }

  /**
   * 😊 Mesaja Emoji Tepkisi Ekle / Kaldır
   */
  async toggleReaction({ params, request, auth, response }: HttpContext) {
    const user = auth.user!
    const emoji = String(request.input('emoji') || '')
      .trim()
      .slice(0, 8)
    if (!emoji) return response.status(422).json({ error: 'Emoji zorunludur.' })
    const message = await discussService.toggleReaction(Number(params.msgId), user.id, emoji)
    if (!message) return response.status(404).json({ error: 'Mesaj bulunamadı.' })
    return response.json({ message })
  }
}
