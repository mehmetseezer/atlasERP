/* ==========================================================================
   Atlas Discuss Addon — Full WhatsApp / Microsoft Teams Client Engine
   Features: Floating Popover <-> Docked Right Sidebar, Unified Newest-First Feed,
   On-Demand New Chat Picker, Emoji Picker, Quick Reactions, Pin, Archive, Delete Chat & Message
   ========================================================================== */
;(function () {
  if (window.__atlasDiscussLoaded) return
  window.__atlasDiscussLoaded = true

  const STORAGE_OPEN = 'atlas_discuss_popup_open'
  const STORAGE_CHANNEL = 'atlas_discuss_active_channel'
  const STORAGE_HIDDEN = 'atlas_discuss_widget_hidden'
  const STORAGE_DOCK = 'atlas_discuss_dock_mode'

  const EMOJI_PALETTE = [
    '👍', '❤️', '😂', '🎉', '🔥', '👏',
    '✅', '⚠️', '📌', '🙏', '😊', '🤝',
    '🚀', '📦', '📊', '💡', '👌', '🤔',
    '😅', '🙌', '💯', '🗓️', '📎', '🔔',
  ]
  const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '👀']

  function getCsrfToken() {
    return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || ''
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  async function apiGet(url) {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      credentials: 'same-origin',
    })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    return res.json()
  }

  async function apiPost(url, payload) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-CSRF-TOKEN': getCsrfToken(),
      },
      credentials: 'same-origin',
      body: JSON.stringify(payload || {}),
    })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    return res.json()
  }

  function bindEmojiPicker(btn, popover, textarea) {
    if (!btn || !popover || !textarea) return
    popover.innerHTML = EMOJI_PALETTE.map(
      (e) => `<button type="button" class="discuss-emoji-item" data-emoji="${e}">${e}</button>`
    ).join('')

    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      const isVisible = popover.style.display === 'grid'
      popover.style.display = isVisible ? 'none' : 'grid'
    })

    popover.addEventListener('click', (e) => {
      const item = e.target.closest('[data-emoji]')
      if (!item) return
      const emoji = item.dataset.emoji
      const start = textarea.selectionStart || textarea.value.length
      const end = textarea.selectionEnd || textarea.value.length
      textarea.value = textarea.value.slice(0, start) + emoji + textarea.value.slice(end)
      textarea.focus()
      textarea.selectionStart = textarea.selectionEnd = start + emoji.length
      popover.style.display = 'none'
    })

    document.addEventListener('click', (e) => {
      if (!popover.contains(e.target) && e.target !== btn && !btn.contains(e.target)) {
        popover.style.display = 'none'
      }
    })
  }

  function renderMessageNode(msg, onRefreshMessage) {
    const row = document.createElement('div')
    row.className = 'discuss-msg-row' + (msg.isMine ? ' is-mine' : '')
    row.dataset.msgId = String(msg.id)

    const reactionsHtml = (msg.reactions || []).length
      ? `<div class="discuss-reactions-row">` +
        msg.reactions
          .map(
            (r) =>
              `<button type="button" class="discuss-reaction-pill${r.reactedByMe ? ' is-mine' : ''}" data-react-emoji="${escapeHtml(r.emoji)}">${escapeHtml(r.emoji)} <span>${r.count}</span></button>`
          )
          .join('') +
        `</div>`
      : ''

    const hoverBarHtml = !msg.isDeleted
      ? `<div class="discuss-msg-hover-bar">` +
        QUICK_REACTIONS.map(
          (em) =>
            `<button type="button" class="discuss-react-quick-btn" data-react-emoji="${em}" title="Tepki ver">${em}</button>`
        ).join('') +
        (msg.isMine
          ? `<button type="button" class="discuss-react-quick-btn" data-del-msg="${msg.id}" title="Mesajı sil" style="color:#c50f1f;"><i class="ti ti-trash"></i></button>`
          : '') +
        `</div>`
      : ''

    row.innerHTML =
      (!msg.isMine
        ? `<div class="discuss-avatar" title="${escapeHtml(msg.senderName)}">${escapeHtml(msg.initials)}</div>`
        : '') +
      `<div style="min-width:0;">` +
      `<div class="discuss-msg-meta"><span>${escapeHtml(msg.isMine ? 'Siz' : msg.senderName)}</span><span>${escapeHtml(msg.time)}</span></div>` +
      `<div class="discuss-bubble${msg.isDeleted ? ' discuss-msg-deleted' : ''}">${escapeHtml(msg.body)}</div>` +
      reactionsHtml +
      hoverBarHtml +
      `</div>`

    row.querySelectorAll('[data-react-emoji]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          const res = await apiPost(`/discuss/api/messages/${msg.id}/react`, {
            emoji: b.dataset.reactEmoji,
          })
          if (res.message && onRefreshMessage) onRefreshMessage(res.message)
        } catch (_) {}
      })
    })

    const delBtn = row.querySelector('[data-del-msg]')
    if (delBtn) {
      delBtn.addEventListener('click', async () => {
        try {
          await apiPost(`/discuss/api/messages/${msg.id}/delete`, {})
          if (onRefreshMessage) {
            onRefreshMessage({ ...msg, isDeleted: true, body: 'Bu mesaj silindi.', reactions: [] })
          }
        } catch (_) {}
      })
    }

    return row
  }

  function filterConversations(conversations, filter, query) {
    const q = (query || '').trim().toLocaleLowerCase('tr')
    return (conversations || []).filter((ch) => {
      if (filter === 'archived') {
        if (!ch.isArchived) return false
      } else {
        if (ch.isArchived) return false
        if (filter === 'unread' && !(ch.unreadCount > 0)) return false
        if (filter === 'direct' && ch.type !== 'direct') return false
        if (filter === 'channel' && ch.type !== 'channel') return false
      }
      if (!q) return true
      return (
        String(ch.name || '').toLocaleLowerCase('tr').includes(q) ||
        String(ch.lastMessagePreview || '').toLocaleLowerCase('tr').includes(q)
      )
    })
  }

  function filterColleagues(colleagues, query) {
    const q = (query || '').trim().toLocaleLowerCase('tr')
    if (!q) return colleagues || []
    return (colleagues || []).filter(
      (u) =>
        String(u.name || '').toLocaleLowerCase('tr').includes(q) ||
        String(u.email || '').toLocaleLowerCase('tr').includes(q)
    )
  }

  function buildConversationRowHtml(ch, activeId) {
    const initials = (ch.name || '?').slice(0, 2).toUpperCase()
    const isActive = activeId === ch.id
    const iconHtml =
      ch.type === 'channel'
        ? `<div class="discuss-avatar" style="background:#ebf3fc;color:#0f6cbd;width:32px;height:32px;font-size:13px;"><i class="ti ti-hash"></i></div>`
        : `<div class="discuss-avatar" style="width:32px;height:32px;font-size:11px;">${escapeHtml(initials)}</div>`

    return (
      `<div class="discuss-conv-row${isActive ? ' is-active' : ''}" data-open-ch="${ch.id}" data-ch-name="${escapeHtml((ch.type === 'channel' ? '# ' : '') + ch.name)}">` +
      iconHtml +
      `<div style="flex:1;min-width:0;">` +
      `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">` +
      `<span style="font-size:12.5px;font-weight:${ch.unreadCount > 0 ? '700' : '600'};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">` +
      (ch.isPinned ? '<i class="ti ti-pin" style="font-size:11px;color:#0f6cbd;margin-right:3px;"></i>' : '') +
      `${escapeHtml(ch.name)}</span>` +
      (ch.lastMessageAt
        ? `<span style="font-size:10px;opacity:.65;flex-shrink:0;">${escapeHtml(ch.lastMessageAt)}</span>`
        : '') +
      `</div>` +
      `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:1px;">` +
      `<span style="font-size:11px;opacity:.7;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">` +
      `${escapeHtml(ch.lastMessagePreview || (ch.type === 'channel' ? 'Kanal sohbeti' : 'Birebir sohbet'))}</span>` +
      (ch.unreadCount > 0 ? `<span class="discuss-unread-pill">${ch.unreadCount}</span>` : '') +
      `</div>` +
      `</div>` +
      `<div class="discuss-conv-actions">` +
      `<button type="button" class="discuss-conv-action-btn" data-pin-ch="${ch.id}" title="${ch.isPinned ? 'Sabitlemeyi kaldır' : 'Yukarı sabitle'}"><i class="ti ti-pin" style="font-size:13px;"></i></button>` +
      `<button type="button" class="discuss-conv-action-btn" data-archive-ch="${ch.id}" title="${ch.isArchived ? 'Arşivden çıkar' : 'Arşivle'}"><i class="ti ${ch.isArchived ? 'ti-archive-off' : 'ti-archive'}" style="font-size:13px;"></i></button>` +
      `<button type="button" class="discuss-conv-action-btn" data-delete-ch="${ch.id}" title="Sohbeti sil" style="color:#c50f1f;"><i class="ti ti-trash" style="font-size:13px;"></i></button>` +
      `</div>` +
      `</div>`
    )
  }

  let pollTimers = []
  function clearPolls() {
    pollTimers.forEach((id) => clearInterval(id))
    pollTimers = []
  }

  // ── 1. Topbar Floating Popover / User-Dockable Right Sidebar ──────────────
  function mountFloatingPopup() {
    const root = document.getElementById('atlas-discuss-floating')
    const topbarSlot = document.getElementById('atlas-topbar-plugin-slot')
    if (!root || !topbarSlot) return

    const onDiscussPage = window.location.pathname.startsWith('/discuss')
    const isHiddenPref = localStorage.getItem(STORAGE_HIDDEN) === 'true'
    if (onDiscussPage || isHiddenPref) {
      root.style.display = 'none'
      const oldBtn = topbarSlot.querySelector('[data-discuss-topbar-btn]')
      if (oldBtn) oldBtn.remove()
      return
    }
    root.style.display = ''

    let fab = topbarSlot.querySelector('[data-discuss-topbar-btn]')
    if (!fab) {
      fab = document.createElement('button')
      fab.type = 'button'
      fab.dataset.discussTopbarBtn = '1'
      fab.className = 'discuss-topbar-btn'
      fab.title = 'Şirket içi mesajlaşma'
      fab.setAttribute('aria-label', 'Şirket içi mesajlaşma')
      fab.innerHTML =
        '<i class="ti ti-messages text-[18px]" aria-hidden="true"></i>' +
        '<span data-discuss-fab-badge class="discuss-topbar-badge" style="display: none;">0</span>'
      topbarSlot.appendChild(fab)
    }

    const fabBadge = fab.querySelector('[data-discuss-fab-badge]')
    const backdrop = root.querySelector('[data-discuss-backdrop]')
    const popup = root.querySelector('[data-discuss-popup]')
    const closeBtn = root.querySelector('[data-discuss-close]')
    const backBtn = root.querySelector('[data-discuss-back]')
    const newChatBtn = root.querySelector('[data-discuss-new-chat-btn]')
    const dockToggleBtn = root.querySelector('[data-discuss-dock-toggle]')
    const activeArchiveBtn = root.querySelector('[data-discuss-active-archive]')
    const activeDeleteBtn = root.querySelector('[data-discuss-active-delete]')
    const expandLink = root.querySelector('[data-discuss-expand]')
    const titleEl = root.querySelector('[data-discuss-title]')
    const listView = root.querySelector('[data-discuss-list-view]')
    const newChatView = root.querySelector('[data-discuss-newchat-view]')
    const chatView = root.querySelector('[data-discuss-chat-view]')
    const searchInput = root.querySelector('[data-discuss-search]')
    const userSearchInput = root.querySelector('[data-discuss-user-search]')
    const filterBar = root.querySelector('[data-discuss-filters]')
    const channelsBox = root.querySelector('[data-discuss-channels]')
    const colleaguesBox = root.querySelector('[data-discuss-colleagues]')
    const messagesBox = root.querySelector('[data-discuss-messages]')
    const form = root.querySelector('[data-discuss-form]')
    const textarea = root.querySelector('[data-discuss-input]')
    const emojiBtn = root.querySelector('[data-discuss-emoji-btn]')
    const emojiPopover = root.querySelector('[data-discuss-emoji-popover]')

    if (!popup || root.dataset.mounted === '1') return
    root.dataset.mounted = '1'

    bindEmojiPicker(emojiBtn, emojiPopover, textarea)

    let isOpen = false
    let isDocked = localStorage.getItem(STORAGE_DOCK) === 'sidebar'
    let activeChannelId = Number(localStorage.getItem(STORAGE_CHANNEL)) || null
    let activeFilter = 'all'
    let searchQuery = ''
    let userSearchQuery = ''
    let lastMsgId = 0
    let workspace = null

    function applyDockMode() {
      popup.classList.toggle('is-docked', isDocked)
      if (dockToggleBtn) {
        dockToggleBtn.title = isDocked
          ? 'Yüzen pencere moduna geç'
          : 'Sağ kenara sidebar olarak sabitle'
        dockToggleBtn.innerHTML = isDocked
          ? '<i class="ti ti-picture-in-picture-off text-sm"></i>'
          : '<i class="ti ti-layout-sidebar-right text-sm"></i>'
      }
      localStorage.setItem(STORAGE_DOCK, isDocked ? 'sidebar' : 'popover')
    }
    applyDockMode()

    function updateBadge(total) {
      if (!fabBadge) return
      if (total > 0) {
        fabBadge.textContent = total > 99 ? '99+' : String(total)
        fabBadge.style.display = 'inline-flex'
      } else {
        fabBadge.style.display = 'none'
      }
    }

    function showList() {
      activeChannelId = null
      localStorage.removeItem(STORAGE_CHANNEL)
      listView.style.display = 'flex'
      if (newChatView) newChatView.style.display = 'none'
      chatView.style.display = 'none'
      backBtn.style.display = 'none'
      if (newChatBtn) newChatBtn.style.display = 'inline-flex'
      if (activeArchiveBtn) activeArchiveBtn.style.display = 'none'
      if (activeDeleteBtn) activeDeleteBtn.style.display = 'none'
      titleEl.textContent = 'Mesajlar'
      expandLink.href = '/discuss'
    }

    function showNewChatPicker() {
      listView.style.display = 'none'
      chatView.style.display = 'none'
      if (newChatView) newChatView.style.display = 'flex'
      backBtn.style.display = 'inline-flex'
      if (newChatBtn) newChatBtn.style.display = 'none'
      if (activeArchiveBtn) activeArchiveBtn.style.display = 'none'
      if (activeDeleteBtn) activeDeleteBtn.style.display = 'none'
      titleEl.textContent = 'Yeni Sohbet Başlat'
      userSearchQuery = ''
      if (userSearchInput) {
        userSearchInput.value = ''
        userSearchInput.focus()
      }
      renderColleagues()
    }

    function replaceMessageNode(updatedMsg) {
      const existing = messagesBox.querySelector(`[data-msg-id="${updatedMsg.id}"]`)
      if (existing) {
        existing.replaceWith(renderMessageNode(updatedMsg, replaceMessageNode))
      }
    }

    async function openChannel(channelId, channelLabel) {
      activeChannelId = channelId
      lastMsgId = 0
      localStorage.setItem(STORAGE_CHANNEL, String(channelId))
      listView.style.display = 'none'
      if (newChatView) newChatView.style.display = 'none'
      chatView.style.display = 'flex'
      backBtn.style.display = 'inline-flex'
      if (newChatBtn) newChatBtn.style.display = 'none'
      if (activeArchiveBtn) activeArchiveBtn.style.display = 'inline-flex'
      if (activeDeleteBtn) activeDeleteBtn.style.display = 'inline-flex'
      titleEl.textContent = channelLabel || 'Sohbet'
      expandLink.href = '/discuss?channel=' + channelId
      messagesBox.innerHTML =
        '<div style="text-align:center;font-size:12px;color:#707070;padding:24px 0;">Yükleniyor…</div>'
      await fetchMessages(false)
      if (textarea) textarea.focus()
    }

    async function fetchMessages(incremental) {
      if (!activeChannelId || !isOpen) return
      try {
        const url =
          `/discuss/api/channels/${activeChannelId}/messages` +
          (incremental && lastMsgId > 0 ? `?after_id=${lastMsgId}` : '')
        const data = await apiGet(url)
        const msgs = data.messages || []
        if (!incremental) {
          messagesBox.innerHTML = ''
          if (msgs.length === 0) {
            messagesBox.innerHTML =
              '<div style="text-align:center;font-size:12px;color:#707070;padding:28px 12px;">Henüz mesaj yok. İlk mesajı gönderin.</div>'
          }
        }
        if (msgs.length > 0) {
          if (incremental && messagesBox.querySelectorAll('[data-msg-id]').length === 0) {
            messagesBox.innerHTML = ''
          }
          for (const m of msgs) {
            if (!messagesBox.querySelector(`[data-msg-id="${m.id}"]`)) {
              messagesBox.appendChild(renderMessageNode(m, replaceMessageNode))
            }
            if (m.id > lastMsgId) lastMsgId = m.id
          }
          messagesBox.scrollTop = messagesBox.scrollHeight
        }
      } catch (_) {}
    }

    function renderColleagues() {
      if (!workspace || !colleaguesBox) return
      const matched = filterColleagues(workspace.colleagues, userSearchQuery)
      colleaguesBox.innerHTML =
        matched.length > 0
          ? matched
              .map(
                (u) =>
                  `<div class="discuss-conv-row" data-open-dm="${u.id}" data-dm-name="${escapeHtml(u.name)}">` +
                  `<div class="discuss-avatar" style="width:30px;height:30px;font-size:10px;">${escapeHtml(u.initials)}</div>` +
                  `<div style="flex:1;min-width:0;">` +
                  `<div style="font-size:12.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(u.name)}</div>` +
                  `<div style="font-size:10.5px;opacity:.65;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(u.email)}</div>` +
                  `</div>` +
                  `<i class="ti ti-message-plus" style="font-size:14px;opacity:.65;"></i>` +
                  `</div>`
              )
              .join('')
          : `<div style="text-align:center;font-size:12px;color:#707070;padding:24px 12px;">Eşleşen kişi bulunamadı.</div>`

      colleaguesBox.querySelectorAll('[data-open-dm]').forEach((row) => {
        row.addEventListener('click', async () => {
          const res = await apiPost('/discuss/api/direct', { user_id: Number(row.dataset.openDm) })
          await refreshBootstrap()
          openChannel(res.channelId, row.dataset.dmName)
        })
      })
    }

    function renderList() {
      if (!workspace) return
      const allConvs = workspace.conversations || []
      const archBtn = filterBar?.querySelector('[data-filter="archived"]')
      if (archBtn) {
        const c = workspace.archivedCount || 0
        archBtn.textContent = c > 0 ? `Arşiv (${c})` : 'Arşiv'
      }

      const filtered = filterConversations(allConvs, activeFilter, searchQuery)
      channelsBox.innerHTML =
        filtered.length > 0
          ? filtered.map((ch) => buildConversationRowHtml(ch, activeChannelId)).join('')
          : `<div style="text-align:center;font-size:12px;color:#707070;padding:28px 12px;">Henüz sohbet yok. Sağ üstteki <strong>Yeni Sohbet</strong> butonuyla başlayın.</div>`

      channelsBox.querySelectorAll('[data-open-ch]').forEach((row) => {
        row.addEventListener('click', (e) => {
          if (e.target.closest('.discuss-conv-actions')) return
          openChannel(Number(row.dataset.openCh), row.dataset.chName)
        })
      })
      channelsBox.querySelectorAll('[data-pin-ch]').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation()
          await apiPost(`/discuss/api/channels/${btn.dataset.pinCh}/pin`, {})
          await refreshBootstrap()
        })
      })
      channelsBox.querySelectorAll('[data-archive-ch]').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation()
          await apiPost(`/discuss/api/channels/${btn.dataset.archiveCh}/archive`, {})
          await refreshBootstrap()
        })
      })
      channelsBox.querySelectorAll('[data-delete-ch]').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation()
          await apiPost(`/discuss/api/channels/${btn.dataset.deleteCh}/delete`, {})
          if (activeChannelId === Number(btn.dataset.deleteCh)) showList()
          await refreshBootstrap()
        })
      })
    }

    async function refreshBootstrap() {
      try {
        workspace = await apiGet('/discuss/api/bootstrap')
        updateBadge(workspace.totalUnread || 0)
        renderList()
        renderColleagues()
      } catch (err) {
        if (String(err.message).includes('403') || String(err.message).includes('401')) {
          root.style.display = 'none'
          fab.remove()
          clearPolls()
        }
      }
    }

    function applyOpenState() {
      popup.style.display = isOpen ? 'flex' : 'none'
      if (backdrop) backdrop.style.display = isOpen && !isDocked ? 'block' : 'none'
      fab.classList.toggle('is-active', isOpen)
      localStorage.setItem(STORAGE_OPEN, isOpen ? 'true' : 'false')
      if (isOpen) {
        refreshBootstrap().then(() => {
          if (activeChannelId && workspace) {
            const found = (workspace.conversations || []).find((c) => c.id === activeChannelId)
            if (found) openChannel(found.id, (found.type === 'channel' ? '# ' : '') + found.name)
            else showList()
          } else {
            showList()
          }
        })
      }
    }

    fab.addEventListener('click', () => {
      isOpen = !isOpen
      applyOpenState()
    })
    closeBtn.addEventListener('click', () => {
      isOpen = false
      applyOpenState()
    })
    if (newChatBtn) newChatBtn.addEventListener('click', showNewChatPicker)
    if (dockToggleBtn) {
      dockToggleBtn.addEventListener('click', () => {
        isDocked = !isDocked
        applyDockMode()
        if (backdrop) backdrop.style.display = isOpen && !isDocked ? 'block' : 'none'
      })
    }
    if (activeArchiveBtn) {
      activeArchiveBtn.addEventListener('click', async () => {
        if (!activeChannelId) return
        await apiPost(`/discuss/api/channels/${activeChannelId}/archive`, {})
        showList()
        await refreshBootstrap()
      })
    }
    if (activeDeleteBtn) {
      activeDeleteBtn.addEventListener('click', async () => {
        if (!activeChannelId) return
        await apiPost(`/discuss/api/channels/${activeChannelId}/delete`, {})
        showList()
        await refreshBootstrap()
      })
    }
    if (backdrop) {
      backdrop.addEventListener('click', () => {
        isOpen = false
        applyOpenState()
      })
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isOpen) {
        isOpen = false
        applyOpenState()
      }
    })
    backBtn.addEventListener('click', () => {
      showList()
      refreshBootstrap()
    })
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        searchQuery = searchInput.value
        renderList()
      })
    }
    if (userSearchInput) {
      userSearchInput.addEventListener('input', () => {
        userSearchQuery = userSearchInput.value
        renderColleagues()
      })
    }
    if (filterBar) {
      filterBar.querySelectorAll('[data-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeFilter = btn.dataset.filter || 'all'
          filterBar.querySelectorAll('[data-filter]').forEach((b) => {
            b.classList.toggle('is-active', b === btn)
          })
          renderList()
        })
      })
    }

    if (form && textarea) {
      const submitMessage = async () => {
        const body = textarea.value.trim()
        if (!body || !activeChannelId) return
        textarea.value = ''
        try {
          const data = await apiPost(`/discuss/api/channels/${activeChannelId}/messages`, { body })
          if (data.message) {
            if (messagesBox.querySelectorAll('[data-msg-id]').length === 0) messagesBox.innerHTML = ''
            messagesBox.appendChild(renderMessageNode(data.message, replaceMessageNode))
            lastMsgId = data.message.id
            messagesBox.scrollTop = messagesBox.scrollHeight
          }
        } catch (_) {}
      }
      form.addEventListener('submit', (e) => {
        e.preventDefault()
        submitMessage()
      })
      textarea.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          submitMessage()
        }
      })
    }

    refreshBootstrap()
    pollTimers.push(
      setInterval(() => {
        if (isOpen && activeChannelId) fetchMessages(true)
        else refreshBootstrap()
      }, 4500)
    )
  }

  // ── 2. Full-Page /discuss Workspace Controller ────────────────────────────
  function mountFullPage() {
    const page = document.getElementById('atlas-discuss-page')
    if (!page || page.dataset.mounted === '1') return
    page.dataset.mounted = '1'

    const convsBox = page.querySelector('[data-page-conversations]')
    const colleaguesBox = document.querySelector('[data-page-colleagues]')
    const searchInput = page.querySelector('[data-page-search]')
    const userSearchInput = document.querySelector('[data-page-user-search]')
    const filterBar = page.querySelector('[data-page-filters]')
    const titleEl = page.querySelector('[data-page-ch-title]')
    const descEl = page.querySelector('[data-page-ch-desc]')
    const pinBtn = page.querySelector('[data-page-pin-btn]')
    const archiveBtn = page.querySelector('[data-page-archive-btn]')
    const deleteBtn = page.querySelector('[data-page-delete-btn]')
    const messagesBox = page.querySelector('[data-page-messages]')
    const form = page.querySelector('[data-page-form]')
    const textarea = page.querySelector('[data-page-input]')
    const emojiBtn = page.querySelector('[data-page-emoji-btn]')
    const emojiPopover = page.querySelector('[data-page-emoji-popover]')
    const newChForm = document.querySelector('[data-new-channel-form]')

    bindEmojiPicker(emojiBtn, emojiPopover, textarea)

    let workspace = null
    let activeChannelId = Number(page.dataset.initialChannel) || null
    let activeFilter = 'all'
    let searchQuery = ''
    let userSearchQuery = ''
    let lastMsgId = 0

    function replaceMessageNode(updatedMsg) {
      const existing = messagesBox.querySelector(`[data-msg-id="${updatedMsg.id}"]`)
      if (existing) {
        existing.replaceWith(renderMessageNode(updatedMsg, replaceMessageNode))
      }
    }

    function updateHeaderButtons() {
      if (!workspace || !activeChannelId) return
      const cur = (workspace.conversations || []).find((c) => c.id === activeChannelId)
      if (!cur) return
      if (pinBtn) {
        pinBtn.querySelector('span').textContent = cur.isPinned ? 'Sabitlemeyi Kaldır' : 'Sabitle'
      }
      if (archiveBtn) {
        archiveBtn.querySelector('span').textContent = cur.isArchived ? 'Arşivden Çıkar' : 'Arşivle'
      }
    }

    function renderColleaguesModal() {
      if (!workspace || !colleaguesBox) return
      const matched = filterColleagues(workspace.colleagues, userSearchQuery)
      colleaguesBox.innerHTML =
        matched.length > 0
          ? matched
              .map(
                (u) =>
                  `<div class="discuss-conv-row" data-open-dm="${u.id}">` +
                  `<div class="discuss-avatar" style="width:32px;height:32px;font-size:11px;">${escapeHtml(u.initials)}</div>` +
                  `<div style="flex:1;min-width:0;">` +
                  `<div style="font-size:12.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(u.name)}</div>` +
                  `<div style="font-size:11px;opacity:.65;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(u.email)}</div>` +
                  `</div>` +
                  `<i class="ti ti-message-plus" style="font-size:15px;color:#0f6cbd;"></i>` +
                  `</div>`
              )
              .join('')
          : `<div style="text-align:center;font-size:12px;color:#707070;padding:24px 8px;">Eşleşen kişi bulunamadı.</div>`

      colleaguesBox.querySelectorAll('[data-open-dm]').forEach((row) => {
        row.addEventListener('click', async () => {
          const res = await apiPost('/discuss/api/direct', { user_id: Number(row.dataset.openDm) })
          await loadWorkspace(false)
          selectChannel(res.channelId)
        })
      })
    }

    function renderSidebar() {
      if (!workspace || !convsBox) return
      const allConvs = workspace.conversations || []
      const archBtn = filterBar?.querySelector('[data-filter="archived"]')
      if (archBtn) {
        const c = workspace.archivedCount || 0
        archBtn.textContent = c > 0 ? `Arşiv (${c})` : 'Arşiv'
      }

      const filtered = filterConversations(allConvs, activeFilter, searchQuery)
      convsBox.innerHTML =
        filtered.length > 0
          ? filtered.map((ch) => buildConversationRowHtml(ch, activeChannelId)).join('')
          : `<div style="text-align:center;font-size:12px;color:#707070;padding:28px 12px;">Sohbet bulunamadı.</div>`

      convsBox.querySelectorAll('[data-open-ch]').forEach((row) => {
        row.addEventListener('click', (e) => {
          if (e.target.closest('.discuss-conv-actions')) return
          selectChannel(Number(row.dataset.openCh))
        })
      })
      convsBox.querySelectorAll('[data-pin-ch]').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation()
          await apiPost(`/discuss/api/channels/${btn.dataset.pinCh}/pin`, {})
          await loadWorkspace(false)
        })
      })
      convsBox.querySelectorAll('[data-archive-ch]').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation()
          await apiPost(`/discuss/api/channels/${btn.dataset.archiveCh}/archive`, {})
          await loadWorkspace(false)
        })
      })
      convsBox.querySelectorAll('[data-delete-ch]').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation()
          const id = Number(btn.dataset.deleteCh)
          await apiPost(`/discuss/api/channels/${id}/delete`, {})
          if (activeChannelId === id) {
            activeChannelId = null
            messagesBox.innerHTML = ''
          }
          await loadWorkspace(true)
        })
      })
      renderColleaguesModal()
      updateHeaderButtons()
    }

    async function fetchMessages(incremental) {
      if (!activeChannelId) return
      try {
        const url =
          `/discuss/api/channels/${activeChannelId}/messages` +
          (incremental && lastMsgId > 0 ? `?after_id=${lastMsgId}` : '')
        const data = await apiGet(url)
        const msgs = data.messages || []
        if (!incremental) {
          messagesBox.innerHTML = ''
          if (msgs.length === 0) {
            messagesBox.innerHTML =
              '<div style="text-align:center;font-size:12px;color:#707070;padding:36px 12px;">Henüz mesaj yok. İlk mesajı gönderin.</div>'
          }
        }
        if (msgs.length > 0) {
          if (incremental && messagesBox.querySelectorAll('[data-msg-id]').length === 0) {
            messagesBox.innerHTML = ''
          }
          for (const m of msgs) {
            if (!messagesBox.querySelector(`[data-msg-id="${m.id}"]`)) {
              messagesBox.appendChild(renderMessageNode(m, replaceMessageNode))
            }
            if (m.id > lastMsgId) lastMsgId = m.id
          }
          messagesBox.scrollTop = messagesBox.scrollHeight
        }
      } catch (_) {}
    }

    async function selectChannel(channelId) {
      activeChannelId = channelId
      lastMsgId = 0
      const ch = (workspace?.conversations || []).find((c) => c.id === channelId)
      if (ch) {
        titleEl.textContent = (ch.type === 'channel' ? '# ' : '') + ch.name
        descEl.textContent =
          ch.description || (ch.type === 'direct' ? 'Birebir özel sohbet' : 'Şirket içi kanal')
      }
      renderSidebar()
      await fetchMessages(false)
      if (textarea) textarea.focus()
    }

    async function loadWorkspace(autoSelect) {
      workspace = await apiGet('/discuss/api/bootstrap')
      if (autoSelect && !activeChannelId && workspace.conversations?.length > 0) {
        const firstActive = workspace.conversations.find((c) => !c.isArchived)
        if (firstActive) activeChannelId = firstActive.id
      }
      renderSidebar()
      if (autoSelect && activeChannelId) await selectChannel(activeChannelId)
    }

    if (searchInput) {
      searchInput.addEventListener('input', () => {
        searchQuery = searchInput.value
        renderSidebar()
      })
    }
    if (userSearchInput) {
      userSearchInput.addEventListener('input', () => {
        userSearchQuery = userSearchInput.value
        renderColleaguesModal()
      })
    }
    if (filterBar) {
      filterBar.querySelectorAll('[data-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeFilter = btn.dataset.filter || 'all'
          filterBar.querySelectorAll('[data-filter]').forEach((b) => {
            b.classList.toggle('is-active', b === btn)
          })
          renderSidebar()
        })
      })
    }
    if (pinBtn) {
      pinBtn.addEventListener('click', async () => {
        if (!activeChannelId) return
        await apiPost(`/discuss/api/channels/${activeChannelId}/pin`, {})
        await loadWorkspace(false)
      })
    }
    if (archiveBtn) {
      archiveBtn.addEventListener('click', async () => {
        if (!activeChannelId) return
        await apiPost(`/discuss/api/channels/${activeChannelId}/archive`, {})
        await loadWorkspace(false)
      })
    }
    if (deleteBtn) {
      deleteBtn.addEventListener('click', async () => {
        if (!activeChannelId) return
        await apiPost(`/discuss/api/channels/${activeChannelId}/delete`, {})
        activeChannelId = null
        messagesBox.innerHTML = ''
        await loadWorkspace(true)
      })
    }
    if (newChForm) {
      newChForm.addEventListener('submit', async (e) => {
        e.preventDefault()
        const fd = new FormData(newChForm)
        const name = String(fd.get('name') || '').trim()
        const description = String(fd.get('description') || '').trim()
        if (!name) return
        const res = await apiPost('/discuss/api/channels', { name, description })
        newChForm.reset()
        await loadWorkspace(false)
        if (res.channel?.id) selectChannel(res.channel.id)
      })
    }
    if (form && textarea) {
      const sendMsg = async () => {
        const body = textarea.value.trim()
        if (!body || !activeChannelId) return
        textarea.value = ''
        const data = await apiPost(`/discuss/api/channels/${activeChannelId}/messages`, { body })
        if (data.message) {
          if (messagesBox.querySelectorAll('[data-msg-id]').length === 0) messagesBox.innerHTML = ''
          messagesBox.appendChild(renderMessageNode(data.message, replaceMessageNode))
          lastMsgId = data.message.id
          messagesBox.scrollTop = messagesBox.scrollHeight
          await loadWorkspace(false)
        }
      }
      form.addEventListener('submit', (e) => {
        e.preventDefault()
        sendMsg()
      })
      textarea.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          sendMsg()
        }
      })
    }

    loadWorkspace(true)
    pollTimers.push(
      setInterval(() => {
        if (activeChannelId) fetchMessages(true)
        loadWorkspace(false)
      }, 4500)
    )
  }

  function boot() {
    clearPolls()
    mountFloatingPopup()
    mountFullPage()
  }

  document.addEventListener('DOMContentLoaded', boot)
  document.addEventListener('turbo:load', boot)
})()
