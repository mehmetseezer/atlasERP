/* ==========================================================================
   Atlas Discuss Addon — Self-Contained Client Engine
   Powers both the Full-Page Teams Workspace (/discuss) and the Floating Popup
   ========================================================================== */
;(function () {
  if (window.__atlasDiscussLoaded) return
  window.__atlasDiscussLoaded = true

  const STORAGE_OPEN = 'atlas_discuss_popup_open'
  const STORAGE_CHANNEL = 'atlas_discuss_active_channel'
  const STORAGE_HIDDEN = 'atlas_discuss_widget_hidden'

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

  function renderMessageNode(msg) {
    const row = document.createElement('div')
    row.className = 'discuss-msg-row' + (msg.isMine ? ' is-mine' : '')
    row.dataset.msgId = String(msg.id)
    row.innerHTML =
      (!msg.isMine
        ? `<div class="discuss-avatar" title="${escapeHtml(msg.senderName)}">${escapeHtml(msg.initials)}</div>`
        : '') +
      `<div style="min-width:0;">` +
      `<div class="discuss-msg-meta"><span>${escapeHtml(msg.isMine ? 'Siz' : msg.senderName)}</span><span>${escapeHtml(msg.time)}</span></div>` +
      `<div class="discuss-bubble">${escapeHtml(msg.body)}</div>` +
      `</div>`
    return row
  }

  // ── Shared Poll Timer Registry (cleaned up cleanly on Turbo visits) ───────
  let pollTimers = []
  function clearPolls() {
    pollTimers.forEach((id) => clearInterval(id))
    pollTimers = []
  }

  // ── 1. Topbar Icon + Right-Side Fluent 2 Slide-Over Drawer Controller ─────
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

    // Inject clean Fluent 2 icon trigger into Global Header utility cluster
    let fab = topbarSlot.querySelector('[data-discuss-topbar-btn]')
    if (!fab) {
      fab = document.createElement('button')
      fab.type = 'button'
      fab.dataset.discussTopbarBtn = '1'
      fab.className = 'discuss-topbar-btn'
      fab.title = 'Şirket içi mesajlaşma'
      fab.setAttribute('aria-label', 'Şirket içi mesajlaşma panelini aç')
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
    const expandLink = root.querySelector('[data-discuss-expand]')
    const titleEl = root.querySelector('[data-discuss-title]')
    const listView = root.querySelector('[data-discuss-list-view]')
    const chatView = root.querySelector('[data-discuss-chat-view]')
    const channelsBox = root.querySelector('[data-discuss-channels]')
    const colleaguesBox = root.querySelector('[data-discuss-colleagues]')
    const messagesBox = root.querySelector('[data-discuss-messages]')
    const form = root.querySelector('[data-discuss-form]')
    const textarea = root.querySelector('[data-discuss-input]')

    if (!popup) return
    if (root.dataset.mounted === '1') return
    root.dataset.mounted = '1'

    let isOpen = false
    let activeChannelId = Number(localStorage.getItem(STORAGE_CHANNEL)) || null
    let lastMsgId = 0
    let workspace = null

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
      listView.style.display = 'block'
      chatView.style.display = 'none'
      backBtn.style.display = 'none'
      titleEl.textContent = 'Şirket İçi Mesajlaşma'
      expandLink.href = '/discuss'
    }

    async function openChannel(channelId, channelLabel) {
      activeChannelId = channelId
      lastMsgId = 0
      localStorage.setItem(STORAGE_CHANNEL, String(channelId))
      listView.style.display = 'none'
      chatView.style.display = 'flex'
      backBtn.style.display = 'inline-flex'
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
              '<div style="text-align:center;font-size:12px;color:#707070;padding:28px 12px;">Henüz mesaj yok. İlk mesajı siz gönderin.</div>'
          }
        }
        if (msgs.length > 0) {
          if (incremental && messagesBox.querySelectorAll('[data-msg-id]').length === 0) {
            messagesBox.innerHTML = ''
          }
          for (const m of msgs) {
            if (!messagesBox.querySelector(`[data-msg-id="${m.id}"]`)) {
              messagesBox.appendChild(renderMessageNode(m))
            }
            if (m.id > lastMsgId) lastMsgId = m.id
          }
          messagesBox.scrollTop = messagesBox.scrollHeight
        }
      } catch (_) {}
    }

    function renderList() {
      if (!workspace) return
      const all = [...(workspace.channels || []), ...(workspace.directs || [])]
      channelsBox.innerHTML = all
        .map(
          (ch) =>
            `<button type="button" class="discuss-channel-item" data-open-ch="${ch.id}" data-ch-name="${escapeHtml((ch.type === 'channel' ? '# ' : '') + ch.name)}">` +
            `<span style="display:flex;align-items:center;gap:8px;min-width:0;">` +
            `<i class="ti ${ch.type === 'channel' ? 'ti-hash' : 'ti-user'}" style="opacity:.7;"></i>` +
            `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(ch.name)}</span>` +
            `</span>` +
            (ch.unreadCount > 0 ? `<span class="discuss-unread-pill">${ch.unreadCount}</span>` : '') +
            `</button>`
        )
        .join('')

      colleaguesBox.innerHTML = (workspace.colleagues || [])
        .map(
          (u) =>
            `<button type="button" class="discuss-channel-item" data-open-dm="${u.id}" data-dm-name="${escapeHtml(u.name)}">` +
            `<span style="display:flex;align-items:center;gap:8px;min-width:0;">` +
            `<span class="discuss-avatar" style="width:22px;height:22px;font-size:9px;">${escapeHtml(u.initials)}</span>` +
            `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(u.name)}</span>` +
            `</span>` +
            `<i class="ti ti-message-plus" style="font-size:13px;opacity:.6;"></i>` +
            `</button>`
        )
        .join('')

      channelsBox.querySelectorAll('[data-open-ch]').forEach((btn) => {
        btn.addEventListener('click', () => {
          openChannel(Number(btn.dataset.openCh), btn.dataset.chName)
        })
      })
      colleaguesBox.querySelectorAll('[data-open-dm]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const res = await apiPost('/discuss/api/direct', { user_id: Number(btn.dataset.openDm) })
            await refreshBootstrap()
            openChannel(res.channelId, btn.dataset.dmName)
          } catch (_) {}
        })
      })
    }

    async function refreshBootstrap() {
      try {
        workspace = await apiGet('/discuss/api/bootstrap')
        updateBadge(workspace.totalUnread || 0)
        renderList()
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
      if (backdrop) backdrop.style.display = isOpen ? 'block' : 'none'
      fab.classList.toggle('is-active', isOpen)
      fab.setAttribute('aria-expanded', isOpen ? 'true' : 'false')
      localStorage.setItem(STORAGE_OPEN, isOpen ? 'true' : 'false')
      if (isOpen) {
        refreshBootstrap().then(() => {
          if (activeChannelId && workspace) {
            const found = [...(workspace.channels || []), ...(workspace.directs || [])].find(
              (c) => c.id === activeChannelId
            )
            if (found) {
              openChannel(found.id, (found.type === 'channel' ? '# ' : '') + found.name)
            } else {
              showList()
            }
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

    if (form && textarea) {
      const submitMessage = async () => {
        const body = textarea.value.trim()
        if (!body || !activeChannelId) return
        textarea.value = ''
        try {
          const data = await apiPost(`/discuss/api/channels/${activeChannelId}/messages`, { body })
          if (data.message) {
            if (messagesBox.querySelectorAll('[data-msg-id]').length === 0) {
              messagesBox.innerHTML = ''
            }
            messagesBox.appendChild(renderMessageNode(data.message))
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
    if (isOpen) applyOpenState()

    pollTimers.push(
      setInterval(() => {
        if (document.hidden) return
        if (isOpen && activeChannelId) {
          fetchMessages(true)
        } else {
          refreshBootstrap()
        }
      }, 5000)
    )
  }

  // ── 2. Full-Page Teams Workspace Controller (/discuss) ────────────────────
  function mountFullPage() {
    const page = document.getElementById('atlas-discuss-page')
    if (!page || page.dataset.mounted === '1') return
    page.dataset.mounted = '1'

    const initialId = Number(page.dataset.initialChannel) || null
    const channelsBox = page.querySelector('[data-page-channels]')
    const directsBox = page.querySelector('[data-page-directs]')
    const colleaguesBox = page.querySelector('[data-page-colleagues]')
    const headerTitle = page.querySelector('[data-page-ch-title]')
    const headerDesc = page.querySelector('[data-page-ch-desc]')
    const messagesBox = page.querySelector('[data-page-messages]')
    const form = page.querySelector('[data-page-form]')
    const textarea = page.querySelector('[data-page-input]')
    const newChForm = page.querySelector('[data-new-channel-form]')

    let activeChannelId = initialId
    let lastMsgId = 0
    let workspace = null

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
              '<div style="text-align:center;font-size:12.5px;color:#707070;padding:48px 16px;">Bu kanalda henüz mesaj yok. İlk mesajı aşağıdan gönderin.</div>'
          }
        }
        if (msgs.length > 0) {
          if (incremental && messagesBox.querySelectorAll('[data-msg-id]').length === 0) {
            messagesBox.innerHTML = ''
          }
          for (const m of msgs) {
            if (!messagesBox.querySelector(`[data-msg-id="${m.id}"]`)) {
              messagesBox.appendChild(renderMessageNode(m))
            }
            if (m.id > lastMsgId) lastMsgId = m.id
          }
          messagesBox.scrollTop = messagesBox.scrollHeight
        }
      } catch (_) {}
    }

    function selectChannel(ch) {
      activeChannelId = ch.id
      lastMsgId = 0
      headerTitle.textContent = (ch.type === 'channel' ? '# ' : '') + ch.name
      headerDesc.textContent =
        ch.description || (ch.type === 'direct' ? 'Birebir şirket içi sohbet' : 'Ekip kanalı')
      renderSidebar()
      fetchMessages(false)
      if (textarea) textarea.focus()
    }

    function renderSidebar() {
      if (!workspace) return
      channelsBox.innerHTML = (workspace.channels || [])
        .map(
          (ch) =>
            `<button type="button" class="discuss-channel-item ${ch.id === activeChannelId ? 'is-active' : ''}" data-select-ch="${ch.id}">` +
            `<span style="display:flex;align-items:center;gap:8px;min-width:0;"><i class="ti ti-hash" style="opacity:.7;"></i><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(ch.name)}</span></span>` +
            (ch.unreadCount > 0 && ch.id !== activeChannelId
              ? `<span class="discuss-unread-pill">${ch.unreadCount}</span>`
              : '') +
            `</button>`
        )
        .join('')

      directsBox.innerHTML =
        (workspace.directs || []).length > 0
          ? workspace.directs
              .map(
                (ch) =>
                  `<button type="button" class="discuss-channel-item ${ch.id === activeChannelId ? 'is-active' : ''}" data-select-ch="${ch.id}">` +
                  `<span style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="discuss-avatar" style="width:22px;height:22px;font-size:9px;">${escapeHtml(ch.name.slice(0, 2).toUpperCase())}</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(ch.name)}</span></span>` +
                  (ch.unreadCount > 0 && ch.id !== activeChannelId
                    ? `<span class="discuss-unread-pill">${ch.unreadCount}</span>`
                    : '') +
                  `</button>`
              )
              .join('')
          : '<div style="padding:4px 10px;font-size:11px;color:#707070;">Henüz birebir sohbet yok</div>'

      colleaguesBox.innerHTML = (workspace.colleagues || [])
        .map(
          (u) =>
            `<button type="button" class="discuss-channel-item" data-start-dm="${u.id}">` +
            `<span style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="discuss-avatar" style="width:22px;height:22px;font-size:9px;">${escapeHtml(u.initials)}</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(u.name)}</span></span>` +
            `<i class="ti ti-message-plus" style="font-size:13px;opacity:.6;"></i>` +
            `</button>`
        )
        .join('')

      const all = [...(workspace.channels || []), ...(workspace.directs || [])]
      page.querySelectorAll('[data-select-ch]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const found = all.find((c) => c.id === Number(btn.dataset.selectCh))
          if (found) selectChannel(found)
        })
      })
      page.querySelectorAll('[data-start-dm]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const res = await apiPost('/discuss/api/direct', { user_id: Number(btn.dataset.startDm) })
            await loadWorkspace(res.channelId)
          } catch (_) {}
        })
      })
    }

    async function loadWorkspace(preferredChannelId) {
      workspace = await apiGet('/discuss/api/bootstrap')
      const all = [...(workspace.channels || []), ...(workspace.directs || [])]
      const targetId = preferredChannelId || activeChannelId || all[0]?.id
      const target = all.find((c) => c.id === targetId) || all[0]
      if (target) {
        selectChannel(target)
      } else {
        renderSidebar()
      }
    }

    if (form && textarea) {
      const sendNow = async () => {
        const body = textarea.value.trim()
        if (!body || !activeChannelId) return
        textarea.value = ''
        try {
          const data = await apiPost(`/discuss/api/channels/${activeChannelId}/messages`, { body })
          if (data.message) {
            if (messagesBox.querySelectorAll('[data-msg-id]').length === 0) {
              messagesBox.innerHTML = ''
            }
            messagesBox.appendChild(renderMessageNode(data.message))
            lastMsgId = data.message.id
            messagesBox.scrollTop = messagesBox.scrollHeight
          }
        } catch (_) {}
      }

      form.addEventListener('submit', (e) => {
        e.preventDefault()
        sendNow()
      })
      textarea.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          sendNow()
        }
      })
    }

    if (newChForm) {
      newChForm.addEventListener('submit', async (e) => {
        e.preventDefault()
        const nameInput = newChForm.querySelector('input[name="name"]')
        const descInput = newChForm.querySelector('input[name="description"]')
        const name = (nameInput?.value || '').trim()
        if (!name) return
        try {
          const res = await apiPost('/discuss/api/channels', {
            name,
            description: descInput?.value || '',
          })
          if (nameInput) nameInput.value = ''
          if (descInput) descInput.value = ''
          await loadWorkspace(res.channel?.id)
        } catch (_) {}
      })
    }

    loadWorkspace(initialId)
    pollTimers.push(
      setInterval(() => {
        if (!document.hidden && activeChannelId) fetchMessages(true)
      }, 4000)
    )
  }

  function bootDiscuss() {
    clearPolls()
    mountFloatingPopup()
    mountFullPage()
  }

  document.addEventListener('turbo:load', bootDiscuss)
  if (document.readyState !== 'loading') {
    bootDiscuss()
  } else {
    document.addEventListener('DOMContentLoaded', bootDiscuss)
  }
})()
