# ADR-0004: Kuyruk ve outbox

- **Durum:** Öneri
- **Tarih:** 2026-12-16
- **Kaynak:** Mimari Kitapçığı v2.1 — Bölüm 1.2, 3.6, 6.2–6.5, 14.5

## Bağlam

Modüller arası olayların "veri yazıldı ama olay kayboldu" ya da "olay gitti ama veri yazılamadı"
durumlarına düşmemesi gerekir. Faz A'da harici broker yoktur; SQLite'ta LISTEN/NOTIFY ve
SKIP LOCKED bulunmaz.

## Karar

- **Veritabanı tabanlı outbox ve kuyruk:** `core_outbox`, `core_inbox`, `core_jobs` tabloları.
- **Yazım:** Olay, aggregate değişikliğiyle aynı transaction'da outbox'a yazılır (ADR-0003).
- **Olay zarfı:** `event_id, type, version, occurred_at, company_id, actor_id, aggregate_id, seq,
  correlation_id, causation_id, payload` (Bölüm 6.3).
- **Teslimat:** En az bir kez; tüketiciler `core_inbox` ile idempotenttir. Aynı aggregate'in olayları
  sırayla işlenir. Üstel geri çekilmeli retry, azami deneme sonrası dead-letter.
- **Faz A (SQLite):** `BEGIN IMMEDIATE` + `UPDATE … RETURNING` ile atomik claim; uyanma için
  kısa aralıklı polling (≈250–1000 ms) ve commit sonrası süreç içi bildirim. Scheduler tekilliği
  `core_schedule_locks` ile; tek instance. SQLite ≥ 3.35 başlangıçta doğrulanır.
- **Faz C (PostgreSQL):** `FOR UPDATE SKIP LOCKED`, LISTEN/NOTIFY + polling güvencesi, advisory lock.
- **Port:** Kuyruk ve outbox bir port arkasındadır; geçişte yalnızca adapter değişir.
- **Gerçek zamanlı UI:** Manifest'te `realtime: true` işaretli olaylar dispatcher'dan sonra
  @adonisjs/transmit (SSE) ile Turbo Stream HTML'i olarak yayımlanır (Bölüm 14.5).

## Sonuçlar

- Faz A'da çok instance desteklenmez.
- Tüketici sözleşme testleri yayımlayanın şemasına karşı CI'da çalışır.

## Değerlendirilen alternatifler

- Harici broker (Redis, RabbitMQ): Faz A için ek altyapı; outbox garantisini tek başına vermez.
- Ayrı WebSocket altyapısı: outbox zaten tek kaynak olduğu için gereksiz.
