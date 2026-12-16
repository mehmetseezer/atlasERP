# ADR-0002: Tenancy (çok şirket)

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-16
- **Kaynak:** Mimari Kitapçığı v2.1 — Bölüm 1.2, 7.6, 8.7

## Bağlam

Atlas tek kurulumda birden çok şirketi barındırır. Başlangıç veritabanı SQLite3'tür (Faz A);
SQLite'ta Row Level Security yoktur. Şirketler arası veri sızıntısı en ağır tehditlerden biridir
(Bölüm 8.2).

## Karar

- **Model:** Tek kurulumda çok şirket; şirket kapsamlı her satırda `company_id` bulunur.
- **Veri kapsamları:** Her tablonun kapsamı manifest'te (`data.tables[].scope`) bildirilir:
  `global` (para birimi, ülke), `company` (sipariş, fatura), `shared` (şirketler arası açıkça
  paylaşılan), `user` (kullanıcıya özel).
- **Faz A (SQLite):** İzolasyon uygulama seviyesinde zorunludur.
  - Company kapsamlı tüm erişim Core'un Scoped Repository tabanından geçer: okumada
    `company_id` filtresi eklenir, yazmada `company_id` Execution Context'ten atanır,
    `company_id`'siz UPDATE/DELETE reddedilir, bağlam yoksa `MissingCompanyContext` hatası.
  - Ham SQL (repository ve migration dışında) lint ile yasaktır; istisna ADR gerektirir.
  - Şema kuralı: company kapsamlı tabloda `company_id NOT NULL`, indeks ve `company_id`
    içeren benzersiz kısıtlar; `atlas db:tenancy-check` doğrular.
  - Test harness iki şirket kurar; her repository A bağlamında çalıştırılıp B satırlarına
    erişilemediği doğrulanır.
- **Company Context:** İstemciden gelen şirket değeri Principal'ın üyelikleriyle doğrulanmadan
  bağlama yazılmaz; doğrulanan `company_id` istek boyunca salt-okunurdur (Bölüm 8.7).
- **Arka plan işleri:** Kuyruk işi, olay zarfı ve cache anahtarı `company_id` taşır; bağlamsız iş
  çalışmaz.
- **Faz C (PostgreSQL):** Aynı uygulama kuralları korunur; ek olarak her transaction başında
  `SET LOCAL app.company_id` ve tablo bazlı RLS politikası. Migration rolü ile çalışma rolü ayrıdır.

## Sonuçlar

- Faz A'da izolasyonun tek savunma hattı uygulama katmanıdır; bu yüzden tenancy testleri CI kapısıdır.
- Şirketler arası işlemler (örn. grup raporu) açık `shared` kapsamı ve ayrı permission ister.

## Değerlendirilen alternatifler

- Şirket başına ayrı veritabanı dosyası: yedekleme ve şirketler arası raporlamayı zorlaştırır.
- RLS'i baştan zorunlu kılmak: SQLite'ta mümkün değil (Faz C'ye ertelendi).
