/**
 * Alpine.data('posTerminal') — perakende kasa ekranı.
 *
 * Sayfa açıkken bağlantı kesilirse nakit ve kart satışı sürer: satışlar bu tarayıcıda bekler, bağlantı gelince
 * `sync` ucuna gönderilir. Her sepetin kimliği baştan üretilir; aynı satış iki kez gönderilse de tek fiş açılır.
 */
import { __ } from '../lib/i18n.js'
import { getCsrfToken } from '../lib/csrf.js'
import { addQty, buildIndex, cartTotal, findCode, kurus, lineAmounts, lira, multiplyQty, parseDecimal, readScan, searchItems } from '../lib/pos_cart.js'
import { dateTimeText, numberLocale } from '../lib/format.js'

const TIMEOUT_MS = 20_000
/** Yazar kasa fişi basana kadar beklenir */
const CHECKOUT_TIMEOUT_MS = 90_000
const RETRY_MS = 15_000
const SYNC_BATCH = 20
const VISIBLE_ITEMS = 60
const HOUR_MS = 3_600_000
const METHODS = { cash: __('Nakit'), card: __('Kart'), gift: __('Hediye çeki') }

/**
 * `locked`: 'device' yazar kasanın yanıtı bekleniyor, 'sent' sunucunun yanıtı alınamadı. İki durumda da satış yazılmış
 * olabilir; sepet değişirse kayıtlı tutar tahsil edilenden farklı kalır.
 */
const emptyCart = () => ({ uuid: crypto.randomUUID(), lines: [], partner: null, note: '', parkedId: '', locked: '' })
const emptyPay = () => ({ list: [], input: '', cardLast4: '', authCode: '', giftCode: '', ecrReceiptNo: '', invoice: false })
const emptyBuyer = () => ({ taxId: '', name: '', taxOffice: '', street: '', district: '', city: '', email: '' })
const money = (text) => Number(text || 0).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const quantity = (text) => Number(text).toLocaleString(numberLocale(), { maximumFractionDigits: 3 })

export function registerPosTerminal(Alpine) {
  Alpine.data('posTerminal', (config) => {
    // Katalog büyüktür; Alpine'in izlemesine girmez.
    let items = []
    let codes = new Map()
    let priceTimer
    let retryTimer
    let syncing = false
    const storage = `atlas:pos:${config.state.register.id}`

    return {
      state: config.state,
      when: dateTimeText,
      canPrint: config.canPrint,
      online: true,
      lastOnline: Date.now(),
      catalogReady: false,
      categories: [],
      category: '',
      term: '',
      results: [],
      cart: emptyCart(),
      selected: -1,
      pay: emptyPay(),
      buyer: emptyBuyer(),
      queue: [],
      dialog: '',
      busy: false,
      error: '',
      fields: {},
      done: null,
      partnerTerm: '',
      partners: [],
      approval: { purpose: '', managerId: '', pin: '', message: '', retry: null, back: '' },
      ret: { number: '', found: null, lines: [], method: 'cash', reason: '', uuid: '' },
      gift: { uuid: '', code: '', amount: '', method: 'cash', validTo: '' },
      shift: { openingCash: '0', summary: null, countedCash: '', zReportNo: '', note: '', approvalId: '' },
      cash: { direction: 'out', amount: '', reason: '' },

      init() {
        this.restore()
        this.$watch('cart', () => this.persist())
        this.onKey = (event) => this.shortcut(event)
        this.onOnline = () => this.reconnect()
        this.onOffline = () => (this.online = false)
        this.onLeave = (event) => {
          if (this.queue.length) event.preventDefault()
        }
        window.addEventListener('keydown', this.onKey)
        window.addEventListener('online', this.onOnline)
        window.addEventListener('offline', this.onOffline)
        window.addEventListener('beforeunload', this.onLeave)
        this.online = navigator.onLine
        retryTimer = setInterval(() => {
          if (!this.online || this.queue.length) this.reconnect()
        }, RETRY_MS)
        this.loadCatalog()
        this.sync()
        this.focusSearch()
      },
      destroy() {
        clearInterval(retryTimer)
        clearTimeout(priceTimer)
        window.removeEventListener('keydown', this.onKey)
        window.removeEventListener('online', this.onOnline)
        window.removeEventListener('offline', this.onOffline)
        window.removeEventListener('beforeunload', this.onLeave)
      },

      // ---- Tarayıcıda saklanan sepet ve bekleyen satışlar
      restore() {
        try {
          this.queue = JSON.parse(localStorage.getItem(`${storage}:queue`) || '[]')
          this.cart = { ...emptyCart(), ...JSON.parse(localStorage.getItem(`${storage}:cart`) || '{}') }
        } catch {
          this.queue = []
        }
      },
      persist() {
        try {
          localStorage.setItem(`${storage}:cart`, JSON.stringify(this.cart))
        } catch {
          // Sepet yalnızca yenilemede kaybolur; satış sürer.
        }
      },
      /** Kuyruk saklanamıyorsa çevrim dışı satış yapılamaz: para alınıp fiş kaybolabilir. */
      saveQueue(queue) {
        localStorage.setItem(`${storage}:queue`, JSON.stringify(queue))
        this.queue = queue
      },

      // ---- Sunucu
      async api(path, body, timeout = TIMEOUT_MS) {
        let response
        try {
          response = await fetch(`${config.base}/${path}`, {
            method: body ? 'POST' : 'GET',
            headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': getCsrfToken() } : {}) },
            signal: AbortSignal.timeout(timeout),
            ...(body ? { body: JSON.stringify(body) } : {}),
          })
        } catch {
          this.online = false
          throw { offline: true, message: __('Sunucuya ulaşılamıyor.'), fields: {} }
        }
        const json = response.headers.get('content-type')?.includes('json') ? await response.json().catch(() => null) : null
        if (response.ok && json && !response.redirected) {
          this.online = true
          this.lastOnline = Date.now()
          return json
        }
        if (response.redirected || response.status === 401 || response.status === 419) throw { message: __('Oturumunuz sona ermiş. Sayfayı yenileyip yeniden giriş yapın; sepet saklanır.'), fields: {} }
        throw { message: json?.message || __('İşlem tamamlanamadı, yeniden deneyin.'), fields: json?.fields || {}, uncertain: !!json?.uncertain, conflict: response.status === 409 }
      },
      /** Tek seferde tek işlem; hata ekranda gösterilir. */
      async run(action) {
        if (this.busy) return
        this.busy = true
        this.error = ''
        this.fields = {}
        try {
          await action()
        } catch (failure) {
          if (!failure || !failure.fields) throw failure
          this.error = failure.message
          this.fields = failure.fields
        } finally {
          this.busy = false
        }
      },
      async refresh() {
        this.state = await this.api('state')
      },
      async loadCatalog() {
        try {
          items = await this.api('catalog')
          codes = buildIndex(items)
          this.categories = [...new Set(items.map((i) => i.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'))
          this.catalogReady = true
          this.search()
        } catch (failure) {
          this.error = __('Ürünler yüklenemedi: {message}', { message: failure.message })
        }
      },
      async reconnect() {
        try {
          await this.refresh()
        } catch {
          return
        }
        if (!this.catalogReady) await this.loadCatalog()
        await this.sync()
      },
      async sync() {
        if (syncing || !this.queue.length) return
        syncing = true
        try {
          const batch = this.queue.slice(0, SYNC_BATCH)
          const { results } = await this.api('sync', { sales: batch.map((q) => q.sale) }, CHECKOUT_TIMEOUT_MS)
          const byId = new Map(results.map((r) => [r.uuid, r]))
          // Gönderilenler arka plandayken yeni satış eklenmiş olabilir; güncel kuyruktan düşülür.
          const rest = this.queue.filter((q) => !byId.get(q.sale.uuid)?.ok).map((q) => (byId.has(q.sale.uuid) ? { ...q, error: byId.get(q.sale.uuid).message } : q))
          const sent = this.queue.length - rest.length
          // Hatalı satış öndeyse arkadakileri bekletmez.
          this.saveQueue([...rest.filter((q) => !q.error), ...rest.filter((q) => q.error)])
          if (sent) this.toast('success', __('{sent} çevrim dışı satış aktarıldı.', { sent }))
        } catch {
          // Bağlantı yine kesildi; zamanlayıcı yeniden dener.
        } finally {
          syncing = false
        }
      },
      toast(type, message) {
        Alpine.store('toasts')?.add({ type, message })
      },

      // ---- Ürün arama ve sepet
      focusSearch() {
        this.$nextTick(() => this.$refs.search?.focus())
      },
      search() {
        this.results = this.catalogReady ? searchItems(items, { text: readScan(this.term).code, category: this.category }, VISIBLE_ITEMS) : []
      },
      pick(category) {
        this.category = category
        this.search()
      },
      /** Okutulan barkod, ürün kodu ya da tek sonuç veren arama; "3*barkod" miktarla ekler. */
      submitSearch() {
        const { qty, code } = readScan(this.term)
        if (!code) return
        const hit = findCode(codes, code)
        if (hit) this.add(hit.item, { uomCode: hit.uomCode, qty: multiplyQty(qty || '1', hit.qty), barcode: hit.barcode })
        else if (this.results.length === 1) this.add(this.results[0], { qty: qty || '1' })
        else {
          this.error = this.results.length ? __('Birden çok ürün bulundu; listeden seçin.') : __('"{code}" bulunamadı.', { code })
          this.$refs.search?.select()
          return
        }
        this.term = ''
        this.search()
      },
      priceOf(item, uomCode = item.saleUomCode) {
        return item.prices.find((p) => p.uomCode === uomCode)?.price
      },
      add(item, { uomCode = item.saleUomCode, qty = '1', barcode = '' } = {}) {
        if (!this.editable()) return
        const unitPrice = this.priceOf(item, uomCode)
        if (!unitPrice) {
          this.error = __('{name}: bu birimin fiyatı yok.', { name: item.name })
          return
        }
        this.error = ''
        const same = this.cart.lines.findIndex((l) => l.variantId === item.variantId && l.uomCode === uomCode && !l.discountRate)
        if (same >= 0) {
          this.cart.lines[same].qty = addQty(this.cart.lines[same].qty, qty)
          this.selected = same
        } else {
          this.cart.lines.push({ variantId: item.variantId, name: item.name, uomCode, qty, unitPrice, discountRate: '', barcode })
          this.selected = this.cart.lines.length - 1
        }
        this.reprice()
      },
      editable() {
        if (this.cart.locked) this.error = __('Bu satışın sonucu bekleniyor; değiştirmeden önce "Satışı bitir"i yeniden deneyin.')
        else if (!this.state.canSell) this.error = __('Satış için bu kasada vardiyanız açık olmalı.')
        else return true
        return false
      },
      setQty(index, value) {
        const qty = parseDecimal(value, 3)
        if (!this.editable() || !qty || Number(qty) === 0) return
        this.cart.lines[index].qty = qty
        this.reprice()
      },
      step(index, by) {
        const line = this.cart.lines[index]
        if (!line) return
        const next = Number(line.qty) + by
        if (next > 0) this.setQty(index, next.toFixed(3))
      },
      setDiscount(index, value) {
        if (!this.editable()) return
        const rate = value === '' ? '0' : parseDecimal(value, 2)
        if (rate === null || Number(rate) > 100) {
          this.error = __('İskonto 0 ile 100 arasında olmalı.')
          return
        }
        this.cart.lines[index].discountRate = Number(rate) ? rate : ''
      },
      removeLine(index) {
        if (!this.editable() || !this.cart.lines[index]) return
        this.cart.lines.splice(index, 1)
        this.selected = Math.min(index, this.cart.lines.length - 1)
      },
      /** Miktara bağlı liste fiyatını sunucudan alır; bağlantı yoksa katalog fiyatı kalır. */
      reprice() {
        clearTimeout(priceTimer)
        priceTimer = setTimeout(() => this.updatePrices().catch(() => {}), 250)
      },
      async updatePrices() {
        const lines = this.cart.lines
        if (!lines.length || this.cart.locked) return false
        const asked = lines.map(({ variantId, uomCode, qty }) => ({ variantId, uomCode, qty }))
        const prices = await this.api('prices', { lines: asked })
        // Yanıt gelene kadar sepet değiştiyse sonraki istek günceller.
        if (this.cart.lines !== lines || lines.length !== asked.length) return false
        let changed = false
        prices.forEach((p, i) => {
          const line = lines[i]
          if (line.variantId !== asked[i].variantId || line.qty !== asked[i].qty || line.unitPrice === p.unitPrice) return
          line.unitPrice = p.unitPrice
          changed = true
        })
        return changed
      },
      amounts: (line) => lineAmounts(line),
      total() {
        return cartTotal(this.cart.lines)
      },
      show: (value) => money(typeof value === 'bigint' ? lira(value) : value),
      qty: quantity,
      clearCart() {
        this.cart = emptyCart()
        this.selected = -1
        this.pay = emptyPay()
        this.buyer = emptyBuyer()
        this.focusSearch()
      },
      /** Askıdan alınmış sepet boşaltılırsa askıdaki kayıt da silinir. */
      cancelCart() {
        if (!this.cart.lines.length || !this.editable()) return
        this.run(async () => {
          if (this.cart.parkedId) {
            await this.api('discard', { id: this.cart.parkedId })
            this.clearCart()
            await this.refresh()
          } else this.clearCart()
        })
      },

      // ---- Askı
      park() {
        if (!this.cart.lines.length || !this.editable()) return
        this.run(async () => {
          await this.api('park', { uuid: this.cart.uuid, lines: this.linesInput(), ...(this.cart.partner ? { partnerId: this.cart.partner.value } : {}), ...(this.cart.note ? { note: this.cart.note } : {}) })
          this.clearCart()
          await this.refresh()
          this.toast('success', __('Satış askıya alındı.'))
        })
      },
      resume(parked) {
        if (this.cart.lines.length) {
          this.error = __('Önce ekrandaki satışı bitirin ya da askıya alın.')
          return
        }
        this.cart = {
          uuid: parked.uuid,
          lines: parked.lines.map((l) => ({ ...l, discountRate: Number(l.discountRate) ? l.discountRate : '', barcode: l.barcode || '' })),
          partner: parked.partnerId ? { value: parked.partnerId, label: parked.partnerName || __('Seçili müşteri') } : null,
          note: parked.note,
          parkedId: parked.id,
          locked: parked.pending ? 'device' : '',
        }
        this.close()
        this.reprice()
      },
      linesInput() {
        return this.cart.lines.map((l) => ({ variantId: l.variantId, uomCode: l.uomCode, qty: l.qty, unitPrice: l.unitPrice, ...(l.discountRate ? { discountRate: l.discountRate } : {}), ...(l.barcode ? { barcode: l.barcode } : {}) }))
      },

      // ---- Müşteri
      findPartners() {
        this.run(async () => {
          this.partners = this.partnerTerm.trim().length < 2 ? [] : await this.api(`partners?q=${encodeURIComponent(this.partnerTerm.trim())}`)
        })
      },
      choosePartner(partner) {
        this.cart.partner = partner
        this.close()
      },

      // ---- Ödeme
      paid() {
        return this.pay.list.reduce((s, p) => s + kurus(p.amount), 0n)
      },
      due() {
        return this.total() - this.paid()
      },
      needsInvoice() {
        return this.total() >= kurus(this.state.invoiceLimit)
      },
      /** Bağlı olmayan cihazda ve çevrim dışı satışta fişin numarası elle yazılır. */
      asksReceiptNo() {
        return !this.pay.invoice && (this.state.fiscal === 'manual' || (this.state.fiscal === 'provider' && !this.online))
      },
      openPay() {
        if (!this.cart.lines.length) return
        if (!this.state.canSell) return void this.editable()
        if (!this.pay.list.length) this.pay.input = lira(this.total()).replace('.', ',')
        if (this.needsInvoice()) this.pay.invoice = true
        this.open('pay')
      },
      methodLabel: (method) => METHODS[method],
      quickCash() {
        const due = this.due()
        const notes = [5000n, 10000n, 20000n, 50000n, 100000n]
        return [...new Set([due, ...notes.map((n) => ((due + n - 1n) / n) * n)])].filter((v) => v > 0n).slice(0, 5)
      },
      addPayment(method, given) {
        const typed = given === undefined ? parseDecimal(this.pay.input, 2) : lira(given)
        const due = this.due()
        if (!typed || kurus(typed) === 0n) {
          this.error = __('Tutarı yazın.')
          return
        }
        if (due <= 0n) return
        const value = kurus(typed)
        if (method !== 'cash' && value > due) {
          this.error = __('{method} tutarı kalan {due} TL\'yi geçemez.', { method: METHODS[method], due: this.show(due) })
          return
        }
        if (method === 'gift' && !this.online) {
          this.error = __('Bağlantı yokken hediye çekinin bakiyesi denetlenemez.')
          return
        }
        this.run(async () => {
          const amount = value > due ? due : value
          const payment = { method, amount: lira(amount) }
          if (method === 'cash' && value > amount) payment.tendered = lira(value)
          if (method === 'card') {
            if (this.pay.cardLast4) payment.cardLast4 = this.pay.cardLast4
            if (this.pay.authCode) payment.authCode = this.pay.authCode
          }
          if (method === 'gift') {
            const code = this.pay.giftCode.trim().toLocaleUpperCase('en')
            if (this.pay.list.some((p) => p.giftCode === code)) throw { message: __('Bu çek ödemeye eklendi.'), fields: {} }
            const { balance } = await this.api(`gift-card?code=${encodeURIComponent(code)}`)
            if (kurus(balance) < amount) payment.amount = balance
            if (kurus(payment.amount) === 0n) throw { message: __('Hediye çekinin bakiyesi kalmamış.'), fields: {} }
            payment.giftCode = code
          }
          this.pay.list.push(payment)
          this.pay.cardLast4 = this.pay.authCode = this.pay.giftCode = ''
          this.pay.input = lira(this.due()).replace('.', ',')
        })
      },
      removePayment(index) {
        if (!this.editable()) return
        this.pay.list.splice(index, 1)
        this.pay.input = lira(this.due()).replace('.', ',')
      },
      change() {
        return this.pay.list.reduce((s, p) => s + (p.tendered ? kurus(p.tendered) - kurus(p.amount) : 0n), 0n)
      },
      checkoutBody(approvalId) {
        const buyer = Object.fromEntries(Object.entries(this.buyer).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v))
        return {
          uuid: this.cart.uuid,
          lines: this.linesInput(),
          payments: this.cart.locked === 'device' && !this.pay.list.length ? [{ method: 'cash', amount: lira(this.total()) }] : this.pay.list,
          ...(this.cart.partner ? { partnerId: this.cart.partner.value } : {}),
          ...(this.pay.invoice ? { buyer } : {}),
          ...(this.pay.ecrReceiptNo.trim() ? { ecrReceiptNo: this.pay.ecrReceiptNo.trim() } : {}),
          ...(approvalId ? { approvalId } : {}),
        }
      },
      async complete(approvalId) {
        if (this.due() !== 0n && this.cart.locked !== 'device') {
          this.error = __('Kalan {due} TL için ödeme alın.', { due: this.show(this.due()) })
          return
        }
        await this.run(async () => {
          const change = this.change()
          if (!this.online) return this.completeOffline(change)
          try {
            const receipt = await this.api('checkout', this.checkoutBody(approvalId), CHECKOUT_TIMEOUT_MS)
            this.finish(receipt, change)
            await this.refresh().catch(() => {})
          } catch (failure) {
            if (failure.offline) this.cart.locked ||= 'sent'
            else this.cart.locked = failure.uncertain ? 'device' : ''
            if (failure.offline) throw { ...failure, message: __('Bağlantı kesildi, satışın kaydedildiği doğrulanamadı. Yeniden "Satışı bitir"e basın: bağlantı yoksa satış bu kasada saklanır, iki kez kaydedilmez.') }
            if (failure.fields?.approvalId) return this.askApproval('discount', failure.message, (id) => this.complete(id))
            if (failure.conflict && !this.cart.locked && (await this.updatePrices().catch(() => false))) {
              this.pay = { ...this.pay, list: [], input: lira(this.total()).replace('.', ',') }
              throw { message: __('Fiyat değişti, yeni toplam {total} TL. Ödemeyi yeniden alın.', { total: this.show(this.total()) }), fields: {} }
            }
            throw failure
          }
        })
      },
      completeOffline(change) {
        if (this.cart.locked === 'device') throw { message: __('Yazar kasanın yanıtı için bağlantı gerekir.'), fields: {} }
        if (this.pay.list.some((p) => p.method === 'gift')) throw { message: __('Bağlantı yokken hediye çeki kullanılamaz.'), fields: {} }
        const since = this.queue.length ? Math.min(this.lastOnline, Date.parse(this.queue[0].sale.offlineAt)) : this.lastOnline
        if (Date.now() - since > this.state.offlineHours * HOUR_MS) throw { message: __('Bağlantı {offlineHours} saatten uzun süredir yok; satış için bağlantının gelmesi gerekir.', { offlineHours: this.state.offlineHours }), fields: {} }
        if (this.needsInvoice() && !this.buyer.taxId.trim()) throw { message: __('Bu tutarda alıcı bilgisi zorunlu.'), fields: { 'buyer.taxId': 'zorunlu' } }
        const over = this.cart.lines.find((l) => Number(l.discountRate || 0) > Number(this.state.discountLimit))
        if (over) throw { message: __('{name}: bağlantı yokken %{discountLimit} üstü iskonto yapılamaz.', { name: over.name, discountLimit: quantity(this.state.discountLimit) }), fields: {} }
        try {
          this.saveQueue([...this.queue, { sale: { ...this.checkoutBody(), offlineAt: new Date().toISOString() }, total: lira(this.total()) }])
        } catch {
          throw { message: __('Tarayıcı satışı saklayamadı; bağlantı gelene kadar satış yapmayın.'), fields: {} }
        }
        this.finish({ offline: true, number: __('Bağlantı gelince verilir'), total: lira(this.total()) }, change)
      },
      finish(receipt, change) {
        this.done = { ...receipt, change, title: __('Satış tamamlandı') }
        this.clearCart()
        this.dialog = 'done'
      },

      // ---- Yönetici onayı
      askApproval(purpose, message, retry) {
        this.approval = { purpose, managerId: this.state.managers[0]?.id || '', pin: '', message, retry, back: this.dialog }
        this.dialog = 'approve'
      },
      approve() {
        this.run(async () => {
          const { purpose, managerId, pin, retry, back } = this.approval
          this.approval.pin = ''
          const result = await this.api('approve', { purpose, managerId, pin })
          if (!result.approved) throw { message: result.message, fields: {} }
          this.dialog = back
          // `run` bitince yeniden denenir.
          setTimeout(() => retry(result.approvalId))
        })
      },

      // ---- İade
      openReturn() {
        this.ret = { number: '', found: null, lines: [], method: 'cash', reason: '', uuid: crypto.randomUUID() }
        this.open('return')
      },
      findReceipt() {
        this.run(async () => {
          const found = await this.api(`returnable?number=${encodeURIComponent(this.ret.number.trim())}`)
          this.ret.found = found
          this.ret.lines = found.lines.map((l) => ({ ...l, take: '', lot: '' }))
          if (!found.lines.length) throw { message: __('Bu fişin bütün ürünleri iade edilmiş.'), fields: {} }
        })
      },
      /** Fişi olmayan iade, sepete okutulan ürünlerle yapılır. */
      returnCart() {
        this.ret.found = { receiptId: '', number: __('Fişsiz iade') }
        this.ret.lines = this.cart.lines.map((l) => ({ variantId: l.variantId, uomCode: l.uomCode, name: l.name, qty: l.qty, take: l.qty, lot: '', tracked: items.find((i) => i.variantId === l.variantId)?.tracked ?? false }))
      },
      async registerReturn(approvalId) {
        const fromReceipt = !!this.ret.found?.receiptId
        const lines = []
        for (const l of this.ret.lines) {
          if (!l.take) continue
          const qty = parseDecimal(l.take, 3)
          if (!qty) {
            this.error = __('{name}: miktarı kontrol edin.', { name: l.name })
            return
          }
          if (Number(qty) > 0) lines.push({ ...(fromReceipt ? { lineId: l.lineId } : { variantId: l.variantId, uomCode: l.uomCode }), qty, ...(l.lot ? { lot: l.lot } : {}) })
        }
        if (!lines.length) {
          this.error = __('İade edilecek miktarı yazın.')
          return
        }
        await this.run(async () => {
          try {
            const receipt = await this.api('returns', { uuid: this.ret.uuid, lines, method: this.ret.method, reason: this.ret.reason, ...(fromReceipt ? { receiptId: this.ret.found.receiptId } : {}), ...(approvalId ? { approvalId } : {}) })
            if (!fromReceipt) this.clearCart()
            this.done = { ...receipt, title: __('İade alındı'), refund: METHODS[this.ret.method] }
            this.dialog = 'done'
          } catch (failure) {
            if (failure.fields?.approvalId) return this.askApproval('return', failure.message, (id) => this.registerReturn(id))
            throw failure
          }
        })
      },

      // ---- Hediye çeki satışı
      openGift() {
        this.gift = { uuid: crypto.randomUUID(), code: '', amount: '', method: 'cash', validTo: '' }
        this.open('gift')
      },
      sellGift() {
        this.run(async () => {
          const amount = parseDecimal(this.gift.amount, 2)
          if (!amount) throw { message: __('Çekin tutarını yazın.'), fields: {} }
          const receipt = await this.api('gift-cards', { uuid: this.gift.uuid, code: this.gift.code.trim(), amount, ...(this.gift.validTo ? { validTo: this.gift.validTo } : {}), payment: { method: this.gift.method, amount } })
          this.done = { ...receipt, title: __('Hediye çeki satıldı') }
          this.dialog = 'done'
        })
      },

      // ---- Vardiya
      openShift() {
        this.run(async () => {
          await this.api('open', { openingCash: parseDecimal(this.shift.openingCash, 2) || this.shift.openingCash })
          await this.refresh()
          this.focusSearch()
        })
      },
      openClose() {
        this.run(async () => {
          if (this.queue.length) throw { message: __('Aktarılmayan {count} çevrim dışı satış var; vardiya bunlar aktarılınca kapanır.', { count: this.queue.length }), fields: {} }
          this.shift = { ...this.shift, summary: await this.api('shift'), countedCash: '', zReportNo: '', note: '' }
          this.open('close')
        })
      },
      async closeShift(approvalId) {
        await this.run(async () => {
          const countedCash = parseDecimal(this.shift.countedCash, 2)
          if (!countedCash) throw { message: __('Kasadaki nakdi sayıp yazın.'), fields: {} }
          try {
            const closed = await this.api('close', { shiftId: this.state.shift.id, countedCash, zReportNo: this.shift.zReportNo.trim(), note: this.shift.note.trim(), ...(approvalId ? { approvalId } : {}) }, CHECKOUT_TIMEOUT_MS)
            this.done = { title: __('Vardiya kapandı'), number: closed.number, difference: closed.difference, warning: closed.warning, shiftUrl: closed.url }
            this.dialog = 'done'
            await this.refresh()
          } catch (failure) {
            if (failure.fields?.approvalId) return this.askApproval('difference', failure.message, (id) => this.closeShift(id))
            throw failure
          }
        })
      },
      saveCash() {
        this.run(async () => {
          await this.api('cash', { shiftId: this.state.shift.id, ...this.cash, amount: parseDecimal(this.cash.amount, 2) || this.cash.amount })
          this.cash = { direction: 'out', amount: '', reason: '' }
          this.close()
          this.toast('success', __('Kasa hareketi kaydedildi.'))
        })
      },

      // ---- Pencereler ve kısayollar
      open(name) {
        this.error = ''
        this.fields = {}
        this.dialog = name
        this.$nextTick(() => this.$root.querySelector(`[data-dialog="${name}"] [data-focus]`)?.focus())
      },
      close() {
        if (this.busy) return
        this.dialog = ''
        this.error = ''
        this.fields = {}
        this.focusSearch()
      },
      shortcut(event) {
        if (event.ctrlKey || event.altKey || event.metaKey) return
        if (event.key === 'Escape' && this.dialog) {
          event.preventDefault()
          return this.close()
        }
        const actions = this.dialog
          ? {}
          : {
              F2: () => this.focusSearch(),
              F4: () => this.open('partner'),
              F6: () => this.park(),
              F7: () => this.open('parked'),
              F8: () => this.$root.querySelector(`[data-line="${this.selected}"] [data-discount]`)?.focus(),
              F9: () => this.$refs.returnButton && this.openReturn(),
              F10: () => this.openPay(),
            }
        const action = this.dialog === 'pay' && event.key === 'F10' ? () => this.complete() : actions[event.key]
        if (!action || !this.state.shift) return
        event.preventDefault()
        action()
      },
    }
  })
}
