import { DateTime } from 'luxon'
import DiscussChannel from '../models/discuss_channel.ts'
import DiscussMember from '../models/discuss_member.ts'
import DiscussMessage from '../models/discuss_message.ts'
import User from '#models/user'

export interface DiscussChannelSummary {
  id: number
  name: string
  slug: string
  type: 'channel' | 'direct'
  description: string | null
  unreadCount: number
  lastMessagePreview: string | null
  lastMessageAt: string | null
  lastMessageTs: number
  peerUserId: number | null
  isArchived: boolean
  isPinned: boolean
}

export class DiscussService {
  /**
   * Ensure default company channels (#genel, #duyurular) exist on first use.
   */
  async ensureDefaultChannels(): Promise<void> {
    const existingCount = await DiscussChannel.query().where('type', 'channel').count('* as total')
    if (Number(existingCount[0]?.$extras?.total ?? 0) > 0) return

    await DiscussChannel.createMany([
      {
        name: 'Genel',
        slug: 'genel',
        type: 'channel',
        description: 'Şirket geneli iletişim ve günlük ekip koordinasyonu',
        isPrivate: false,
      },
      {
        name: 'Duyurular',
        slug: 'duyurular',
        type: 'channel',
        description: 'Önemli şirket içi duyurular ve operasyon bilgilendirmeleri',
        isPrivate: false,
      },
    ])
  }

  /**
   * Return all visible channels, direct messages, unread counts, and colleagues for a user.
   */
  async getWorkspaceForUser(userId: number) {
    await this.ensureDefaultChannels()

    const [publicChannels, memberships, users] = await Promise.all([
      DiscussChannel.query()
        .where('type', 'channel')
        .where('is_private', false)
        .orderBy('id', 'asc'),
      DiscussMember.query().where('user_id', userId),
      User.query().orderBy('full_name', 'asc'),
    ])

    const userMap = new Map(users.map((u) => [u.id, u]))
    const memberChannelIds = memberships.map((m) => m.channelId)
    const membershipMap = new Map(memberships.map((m) => [m.channelId, m]))

    const directChannels = memberChannelIds.length
      ? await DiscussChannel.query()
          .where('type', 'direct')
          .whereIn('id', memberChannelIds)
          .preload('members')
          .orderBy('last_message_at', 'desc')
      : []

    const allChannels = [...publicChannels, ...directChannels]
    const summaries: DiscussChannelSummary[] = []
    let totalUnread = 0

    for (const ch of allChannels) {
      const mem = membershipMap.get(ch.id)
      const lastReadId = mem?.lastReadMessageId ?? 0

      const [unreadRow, lastMsg] = await Promise.all([
        DiscussMessage.query()
          .where('channel_id', ch.id)
          .where('id', '>', lastReadId)
          .whereNot('sender_id', userId)
          .count('* as total'),
        DiscussMessage.query().where('channel_id', ch.id).orderBy('id', 'desc').first(),
      ])

      const unreadCount = Number(unreadRow[0]?.$extras?.total ?? 0)
      const isArchived = Boolean(mem?.isArchived)
      const isPinned = Boolean(mem?.isPinned)
      if (!isArchived) {
        totalUnread += unreadCount
      }

      let displayName = ch.name
      let peerUserId: number | null = null
      if (ch.type === 'direct') {
        const peer = ch.members?.find((m) => m.userId !== userId)
        if (peer) {
          peerUserId = peer.userId
          const peerUser = userMap.get(peer.userId)
          displayName = peerUser ? peerUser.fullName || peerUser.email : `Kullanıcı #${peer.userId}`
        }
      }

      const lastMessageTs = lastMsg?.createdAt
        ? lastMsg.createdAt.toMillis()
        : ch.lastMessageAt
          ? ch.lastMessageAt.toMillis()
          : ch.createdAt
            ? ch.createdAt.toMillis()
            : 0

      summaries.push({
        id: ch.id,
        name: displayName,
        slug: ch.slug,
        type: ch.type,
        description: ch.description,
        unreadCount,
        lastMessagePreview: lastMsg ? lastMsg.body.slice(0, 70) : null,
        lastMessageAt: lastMsg?.createdAt ? lastMsg.createdAt.toFormat('HH:mm') : null,
        lastMessageTs,
        peerUserId,
        isArchived,
        isPinned,
      })
    }

    // WhatsApp / Teams Unified Feed: Pinned first, then newest message activity on top!
    summaries.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1
      return b.lastMessageTs - a.lastMessageTs
    })

    const colleagues = users
      .filter((u) => u.id !== userId)
      .map((u) => ({
        id: u.id,
        name: u.fullName || u.email,
        email: u.email,
        initials: (u.fullName || u.email).slice(0, 2).toUpperCase(),
      }))

    const archivedCount = summaries.filter((s) => s.isArchived).length

    return {
      conversations: summaries,
      channels: summaries.filter((s) => s.type === 'channel' && !s.isArchived),
      directs: summaries.filter((s) => s.type === 'direct' && !s.isArchived),
      colleagues,
      totalUnread,
      archivedCount,
    }
  }

  /**
   * Toggle per-user archive state for a channel or direct conversation.
   */
  async toggleArchive(channelId: number, userId: number): Promise<boolean> {
    const mem = await DiscussMember.firstOrCreate(
      { channelId, userId },
      { lastReadMessageId: 0, isMuted: false, isArchived: false, isPinned: false }
    )
    mem.isArchived = !mem.isArchived
    if (mem.isArchived) mem.isPinned = false
    await mem.save()
    return mem.isArchived
  }

  /**
   * Toggle per-user pin state for a channel or direct conversation.
   */
  async togglePin(channelId: number, userId: number): Promise<boolean> {
    const mem = await DiscussMember.firstOrCreate(
      { channelId, userId },
      { lastReadMessageId: 0, isMuted: false, isArchived: false, isPinned: false }
    )
    mem.isPinned = !mem.isPinned
    if (mem.isPinned) mem.isArchived = false
    await mem.save()
    return mem.isPinned
  }

  /**
   * Create a new public channel.
   */
  async createChannel(params: { name: string; description?: string | null; createdBy: number }) {
    const cleanName = params.name.trim()
    const baseSlug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9ğüşöçı]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'kanal'
    const slug = `${baseSlug}-${Date.now().toString(36).slice(-4)}`

    const channel = await DiscussChannel.create({
      name: cleanName,
      slug,
      type: 'channel',
      description: params.description?.trim() || null,
      isPrivate: false,
      createdBy: params.createdBy,
    })

    await DiscussMember.firstOrCreate(
      { channelId: channel.id, userId: params.createdBy },
      { lastReadMessageId: 0, isMuted: false }
    )

    return channel
  }

  /**
   * Find or create a 1-to-1 Direct Message channel between two users.
   */
  async getOrCreateDirectChannel(userAId: number, userBId: number) {
    const [low, high] = userAId < userBId ? [userAId, userBId] : [userBId, userAId]
    const slug = `dm-${low}-${high}`

    let channel = await DiscussChannel.findBy('slug', slug)
    if (!channel) {
      channel = await DiscussChannel.create({
        name: `DM ${low}-${high}`,
        slug,
        type: 'direct',
        isPrivate: true,
        createdBy: userAId,
      })
    }

    await DiscussMember.firstOrCreate(
      { channelId: channel.id, userId: userAId },
      { lastReadMessageId: 0, isMuted: false }
    )
    await DiscussMember.firstOrCreate(
      { channelId: channel.id, userId: userBId },
      { lastReadMessageId: 0, isMuted: false }
    )

    return channel
  }

  /**
   * Verify a user can access a channel.
   */
  async canAccessChannel(channelId: number, userId: number): Promise<DiscussChannel | null> {
    const channel = await DiscussChannel.find(channelId)
    if (!channel) return null
    if (channel.type === 'channel' && !channel.isPrivate) return channel
    const member = await DiscussMember.query()
      .where('channel_id', channelId)
      .where('user_id', userId)
      .first()
    return member ? channel : null
  }

  /**
   * Fetch messages in a channel (optionally incremental after a message ID) and mark read.
   */
  async getMessages(channelId: number, userId: number, afterId = 0) {
    let query = DiscussMessage.query().where('channel_id', channelId).orderBy('id', 'asc')
    if (afterId > 0) {
      query = query.where('id', '>', afterId)
    } else {
      query = query.limit(80)
    }
    const messages = await query

    const latestId = messages.length ? messages[messages.length - 1].id : afterId
    if (latestId > 0) {
      await this.markRead(channelId, userId, latestId)
    }

    return messages.map((m) => ({
      id: m.id,
      channelId: m.channelId,
      senderId: m.senderId,
      senderName: m.senderName,
      initials: m.senderName.slice(0, 2).toUpperCase(),
      isMine: m.senderId === userId,
      body: m.body,
      time: m.createdAt ? m.createdAt.toFormat('HH:mm') : '',
      date: m.createdAt ? m.createdAt.toFormat('dd.MM.yyyy') : '',
    }))
  }

  /**
   * Persist a new message and update channel timestamp & sender read cursor.
   */
  async sendMessage(params: {
    channelId: number
    senderId: number
    senderName: string
    body: string
  }) {
    const body = params.body.trim()
    if (!body) throw new Error('Mesaj içeriği boş olamaz.')

    const msg = await DiscussMessage.create({
      channelId: params.channelId,
      senderId: params.senderId,
      senderName: params.senderName,
      body,
    })

    await DiscussChannel.query()
      .where('id', params.channelId)
      .update({ last_message_at: DateTime.now().toSQL() })

    await this.markRead(params.channelId, params.senderId, msg.id)

    return {
      id: msg.id,
      channelId: msg.channelId,
      senderId: msg.senderId,
      senderName: msg.senderName,
      initials: msg.senderName.slice(0, 2).toUpperCase(),
      isMine: true,
      body: msg.body,
      time: msg.createdAt ? msg.createdAt.toFormat('HH:mm') : '',
      date: msg.createdAt ? msg.createdAt.toFormat('dd.MM.yyyy') : '',
    }
  }

  /**
   * Update user's read cursor on a channel.
   */
  async markRead(channelId: number, userId: number, lastMessageId: number): Promise<void> {
    const member = await DiscussMember.firstOrCreate(
      { channelId, userId },
      { lastReadMessageId: lastMessageId, isMuted: false }
    )
    if (lastMessageId > (member.lastReadMessageId || 0)) {
      member.lastReadMessageId = lastMessageId
      await member.save()
    }
  }
}

const discussService = new DiscussService()
export default discussService
