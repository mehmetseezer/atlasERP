# ADR-0012: Üçüncü taraf modül izolasyonu

- **Durum:** Açık — kapsam dışı (v1)
- **Tarih:** 2026-12-16
- **Kaynak:** Mimari Kitapçığı v2.1 — Bölüm 1.4, 8.8, 13.1, 13.2

## Bağlam

Seviye 1 (kurum içi) modüller Core ile aynı process'te çalışır; manifest izinleri bir sandbox
değildir. Güvenilmeyen kod için tek gerçek çözüm ayrı process/container'dır.

## Önerilen yön (Faz 2/3)

- Veri/mantık için WASM, UI için iframe sandbox; ayrı ve gerektiğinde eklenecek alt sistem.
- Seviye 2 modül yalnızca RPC/HTTP contract ile konuşur; doğrudan DB erişimi yok; CPU/bellek/süre limiti.

## v1 kararı

Manifest'te `trust: "external"` olan modül doğrulamada reddedilir. İlk sürümde yalnızca kurum
içi modüller desteklenir (Bölüm 13.2'deki önerilen yanıt).
