# ADR-0008: Güvenlik protokolü ve kimlik sahipliği

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-16
- **Kaynak:** Mimari Kitapçığı v2.1 — Bölüm 1.2, 3.7, 7.5, 8

## Bağlam

Güvenlik adımlarının modül geliştiricisinin dikkatine bırakılması, unutulan yetki kontrolleri ve
şirketler arası sızıntı üretir. Kimlik verisinin sahibi de net olmalıdır.

## Karar

- **Atlas Güvenlik Protokolü (AGP):** Core'a gömülü zorunlu hat. İlkeler: deny-by-default, fail
  closed, açık bağlam, en az yetki, derinlemesine savunma, izlenebilirlik, güvenli varsayılanlar.
- **İstek hattı (12 adım, sırası sabit):** TLS/proxy → başlık + CORS → limitler (429/413) → CSRF (419)
  → authentication (401) → company context (403) → doğrulama (422) → yetki: permission + policy
  (403) → scoped UoW → handler → audit + redaksiyon → güvenli başlıklarla yanıt. Arka plan işleri ve
  CLI 5–11. adımları aynı bus üzerinden uygular.
- **Kimlik doğrulama:** Argon2id (asgari 12 karakter, sızdırılmış parola reddi); sunucu tarafı oturum
  (`core_sessions`, kimlik hash'li; çerez HttpOnly, Secure, SameSite=Lax; giriş ve yetki
  değişiminde rotasyon; boşta ve mutlak zaman aşımı); API token 256 bit, yalnızca hash saklanır,
  ability listesi, son kullanma, iptal. MFA ilk sürümde uygulanmaz; Principal'da `authMethod` ve
  `mfaLevel` alanları ayrılır.
- **Principal:** `userId`, `kind` (user | service | system), `authMethod` (session | token |
  internal), `mfaLevel`, `tokenAbilities`, `onBehalfOf` (Bölüm 8.5).
- **Yetki:** İzin adı `<modül>.<kaynak>.<eylem>`; roller şirket üyeliği başına; etkin izin = rollerin
  birleşimi ∩ token ability'leri; değerlendirme sırası kimlik → üyelik → permission → policy.
  Permission bildirmeyen handler kaydolmaz; public uçlar açıkça işaretlenir ve CI'da listelenir.
  Platform yöneticisi şirket verisini okuyamaz; gerekirse süreli, gerekçeli, audit'li break-glass.
- **Kimlik sahipliği:** Kullanıcı, şirket, rol ve üyelik verisi Base modülüne aittir. Core,
  `IdentityStore` ve `MembershipStore` portlarını tanımlar; Base uygular. Base zorunlu ve ilk
  başlayan modüldür.
- **Audit:** `core_audit_log` append-only (SQLite'ta tetikleyici ile UPDATE/DELETE engeli),
  opsiyonel hash zinciri (`atlas audit:verify`). Kritik işlemde audit yazılamazsa işlem başarısızdır.
- **Web güvenliği:** CSRF (oturum uçlarında), izinli origin listesi, CSP/HSTS/nosniff/Referrer-Policy/
  frame koruması, şema tabanlı girdi doğrulama (bilinmeyen alan reddi), şablonlarda varsayılan kaçış,
  rate/body limitleri.
- **Modül güveni:** Seviye 1 (kurum içi) modüller aynı process'te çalışır; manifest izinleri sandbox
  değildir. Seviye 2 (üçüncü taraf) v1 kapsamı dışıdır (ADR-0012).

## Sonuçlar

- Uygulama aşamaları: HTTP sınırı (başlıklar, CSRF, oturum çerezi) Aşama 4'te; tam kimlik
  doğrulama, rol/policy, audit Aşama 6'da (Bölüm 12.1).
- CI kapıları: yetki matrisi, tenancy sızıntı, mimari sınır, fuzz, oturum/token, bağımlılık ve sır
  taraması, audit bütünlüğü (Bölüm 8.13).

## Değerlendirilen alternatifler

- Güvenliği controller/middleware seviyesine bırakmak: unutulabilir; bus'ta zorunlu hat tercih edildi.
- Kimlik verisini Core'da tutmak: Core iş verisi tutmaz ilkesine aykırı.
