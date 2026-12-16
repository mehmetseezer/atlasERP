# ADR-0003: Transaction ve Unit of Work

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-16
- **Kaynak:** Mimari Kitapçığı v2.1 — Bölüm 1.2, 3.7, 7.2, 7.7

## Bağlam

İş kuralları ile transaction yönetiminin karışması, unutulan commit/rollback ve olay kaybı
hatalarına yol açar. SQLite tek yazarlıdır; okuma→yazma yükseltmesi kilitlenme üretir.

## Karar

- **Sınır:** Bir command handler bir Unit of Work'tür. Transaction'ı Command Bus açar ve kapatır;
  domain ve application kodu transaction yönetmez.
- **Taşıma:** Aktif transaction AsyncLocalStorage (Execution Context, alan `uow`) ile taşınır;
  repository'ler otomatik katılır.
- **SQLite:** Yazma transaction'ları `BEGIN IMMEDIATE` ile açılır ve tek, serileştirilmiş yazma
  bağlantısından (writer queue) geçer. Handler içinde dış I/O (mail, HTTP) yapılmaz.
- **Outbox:** Aggregate'in topladığı olaylar aynı transaction'da `core_outbox`'a yazılır (ADR-0004).
- **Query:** Okuma sorguları transaction gerektirmez; tutarlı okuma gerekiyorsa read-only transaction.
- **Modüller arası command:** Varsayılan olarak çağıranın transaction'ına katılır; ayrı transaction
  açıkça `REQUIRES_NEW` ile işaretlenir.
- **Hata:** Handler hatasında ROLLBACK; outbox yazılmaz. Commit sonrası kancalar (dispatcher'ı
  uyandırma) transaction dışında çalışır.

## Sonuçlar

- Modül geliştiricisi transaction'ı unutamaz; tüm yazma yolu bus'tan geçer.
- Yazma kuyruğu derinliği ve bekleme süresi metrik olarak izlenir.

## Değerlendirilen alternatifler

- Handler içinde elle transaction: unutulma ve tutarsızlık riski.
- `BEGIN DEFERRED`: SQLite'ta yükseltme sırasında `SQLITE_BUSY` kilitlenmeleri.
