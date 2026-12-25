/**
 * Sample data for the kitchen sink page.
 *
 * Shared by the standalone renderer (render.mjs) and by any host app that wants to
 * mount the page at a route, e.g. `view.render('ui::kitchen_sink/index', kitchenSinkFixtures())`.
 */

/** Minimal stand-in for a luxon DateTime, enough for the chatter partial. */
function fakeDateTime(iso) {
  return { toFormat: () => iso.replace('T', ' ').slice(0, 16), toISO: () => iso }
}

export function kitchenSinkFixtures() {
  return {
    selectOptions: [
      { value: 'tr', label: 'Türkiye', sublabel: 'TR' },
      { value: 'de', label: 'Almanya', sublabel: 'DE' },
      { value: 'us', label: 'Amerika Birleşik Devletleri', sublabel: 'US' },
      { value: 'fr', label: 'Fransa', sublabel: 'FR', disabled: true },
    ],
    primitiveOptions: [
      { name: 'Taslak', value: 'draft', isSelected: false },
      { name: 'Onaylandı', value: 'confirmed', isSelected: true },
    ],
    customFields: [
      {
        code: 'segment',
        label: 'Segment',
        type: 'select',
        required: true,
        options: [
          { value: 'a', label: 'A sınıfı' },
          { value: 'b', label: 'B sınıfı' },
        ],
      },
      { code: 'visit', label: 'Ziyaret günü', type: 'date', required: false },
      { code: 'vip', label: 'Öncelikli müşteri', type: 'boolean', required: false },
    ],
    tabs: [
      { id: 'general', label: 'Genel', icon: 'ti ti-info-circle' },
      { id: 'lines', label: 'Satırlar', icon: 'ti ti-list', count: 12 },
      { id: 'history', label: 'Geçmiş', icon: 'ti ti-history', count: 3 },
    ],
    breadcrumbs: [
      { label: 'Ana sayfa', url: '/' },
      { label: 'Satış', url: '#' },
      { label: 'Siparişler', url: null },
    ],
    stages: [
      { id: 'lead', label: 'Aday', completed: true },
      { id: 'qualify', label: 'Nitelendirme', completed: true },
      { id: 'propose', label: 'Teklif', active: true },
      { id: 'close', label: 'Kapanış' },
    ],
    pagination: { currentPage: 2, lastPage: 7, perPage: 20, total: 134 },
    tableHeaders: [
      { label: 'Sipariş No' },
      { label: 'Müşteri' },
      { label: 'Durum' },
      { label: 'Tutar', align: 'right' },
    ],
    tableRows: [
      {
        code: 'SO-0001',
        customer: 'Anadolu Gıda A.Ş.',
        status: 'Onaylandı',
        variant: 'success',
        amount: '12.450,00 ₺',
      },
      {
        code: 'SO-0002',
        customer: 'Ege Tekstil Ltd.',
        status: 'Taslak',
        variant: 'neutral',
        amount: '3.980,50 ₺',
      },
      {
        code: 'SO-0003',
        customer: 'Marmara Lojistik',
        status: 'Gecikti',
        variant: 'danger',
        amount: '27.100,00 ₺',
      },
    ],
    chatterLogs: [
      {
        author: 'Ayşe Yılmaz',
        action: 'GÜNCELLEDİ',
        summary: 'Sipariş durumu Taslak → Onaylandı olarak değiştirildi.',
        details: 'status: draft → confirmed',
        createdAt: fakeDateTime('2026-12-16T10:24:00'),
      },
      {
        author: 'Mehmet Kaya',
        action: 'OLUŞTURDU',
        summary: 'Sipariş oluşturuldu.',
        createdAt: fakeDateTime('2026-12-15T16:02:00'),
      },
    ],
    kanbanColumns: [
      {
        id: 'new',
        title: 'Yeni',
        dotHex: '#0f6cbd',
        totalLabel: '2 kayıt',
        items: [
          {
            id: 1,
            code: 'OPP-101',
            title: 'ERP lisans yenileme',
            subtitle: 'Anadolu Gıda',
            subtitleIcon: 'ti ti-building',
            amountLabel: '45.000 ₺',
            ownerName: 'Ayşe Yılmaz',
            initials: 'AY',
            dateLabel: '20 Ara',
            progressPercent: 20,
          },
          {
            id: 2,
            code: 'OPP-102',
            title: 'Depo otomasyonu',
            subtitle: 'Marmara Lojistik',
            amountLabel: '120.000 ₺',
            ownerName: 'Mehmet Kaya',
            initials: 'MK',
            dateLabel: '05 Oca',
            badgeText: 'Sıcak',
            badgeColor: 'danger',
          },
        ],
      },
      {
        id: 'proposal',
        title: 'Teklif',
        dotHex: '#8a5a00',
        totalLabel: '1 kayıt',
        items: [
          {
            id: 3,
            code: 'OPP-103',
            title: 'Bordro modülü',
            subtitle: 'Ege Tekstil',
            amountLabel: '18.500 ₺',
            ownerName: 'Zeynep Demir',
            initials: 'ZD',
            dateLabel: '12 Ara',
            isOverdue: true,
            progressPercent: 60,
          },
        ],
      },
      { id: 'won', title: 'Kazanıldı', dotHex: '#107c10', totalLabel: '0 kayıt', items: [] },
    ],
    scheduleBoard: {
      rowTitle: 'İş merkezi',
      days: [
        { date: '2026-12-14', label: '14 Ara Pzt', isToday: true },
        { date: '2026-12-15', label: '15 Ara Sal' },
        { date: '2026-12-16', label: '16 Ara Çar' },
      ],
      rows: [
        {
          id: 'torna',
          label: 'Torna',
          meta: '8 sa/gün',
          cells: [
            { date: '2026-12-14', load: '9,5 / 8 sa', level: 'over', items: [{ id: '1:10', title: 'IE-0001', subtitle: '10 Tornalama', href: '#', movable: true, pinned: true, warnings: ['Malzeme eksik'] }] },
            { date: '2026-12-15', load: '2 / 8 sa', items: [{ id: '1:10', title: 'IE-0001', subtitle: '10 Tornalama', href: '#', continued: true, warnings: [] }] },
            { date: '2026-12-16', load: '', level: 'off', items: [] },
          ],
        },
      ],
    },
    calendar: {
      month: '2026-12',
      days: Array.from({ length: 35 }, (_, i) => new Date(Date.UTC(2026, 10, 30 + i)).toISOString().slice(0, 10)),
      today: '2026-12-16',
      items: [
        { date: '2026-12-16', title: 'Demir Çelik görüşmesi', href: '#', tag: 'Arama' },
        { date: '2026-12-09', title: 'Teklif takibi', href: '#', tag: 'Görev', done: true },
      ],
      previous: '#',
      next: '#',
      todayHref: '#',
    },
    gantt: {
      leftHeader: 'Görevler',
      totalItems: 3,
      overdueCount: 1,
      todayPercent: 42,
      columns: [
        { label: 'Pzt', subLabel: '14 Ara' },
        { label: 'Sal', subLabel: '15 Ara' },
        { label: 'Çar', subLabel: '16 Ara', isToday: true },
        { label: 'Per', subLabel: '17 Ara' },
        { label: 'Cum', subLabel: '18 Ara' },
        { label: 'Cmt', subLabel: '19 Ara', isWeekend: true },
        { label: 'Paz', subLabel: '20 Ara', isWeekend: true },
      ],
      groups: [
        {
          label: 'Analiz',
          dotHex: '#0f6cbd',
          summaryLabel: '%70',
          items: [
            {
              title: 'Gereksinim toplama',
              subtitle: 'Faz A',
              leftPercent: 0,
              widthPercent: 40,
              progressPercent: 100,
              barColor: '#0f6cbd',
              initials: 'AY',
              ownerName: 'Ayşe Yılmaz',
              dateLabel: '14–16 Ara',
            },
            {
              title: 'Veri modeli',
              subtitle: 'Faz A',
              leftPercent: 28,
              widthPercent: 30,
              progressPercent: 40,
              barColor: '#4f52b2',
              initials: 'MK',
              ownerName: 'Mehmet Kaya',
              dateLabel: '16–17 Ara',
              isOverdue: true,
            },
          ],
        },
        {
          label: 'Geliştirme',
          dotHex: '#107c10',
          items: [
            {
              title: 'Arayüz paketi',
              subtitle: 'packages/ui',
              leftPercent: 42,
              widthPercent: 45,
              progressPercent: 10,
              barColor: '#107c10',
              initials: 'ZD',
              ownerName: 'Zeynep Demir',
              dateLabel: '16–19 Ara',
            },
          ],
        },
      ],
    },
  }
}
