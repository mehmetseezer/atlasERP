# ADR-0013: Dağıtım modeli — müşteri başına ayrı kurulum

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-16
- **Kaynak:** Proje sahibinin kararı (2026-12-16); Mimari Kitapçığı v2.1 Bölüm 1.2, 7, 8 ile uyumlu

## Bağlam

Kitapçık tek deploy birimi bir Modular Monolith tanımlar ve tek kurulumda çok şirket (ADR-0002)
destekler; birden çok müşterinin aynı sunucuyu paylaştığı barındırılan (SaaS) bir modeli ayrıca
ele almaz. Proje sahibi, ilk aşamada her müşterinin kendi sunucusunda çalışmasına karar verdi.

## Karar

- **Faz 1 — müşteri başına kurulum (şimdi):** Her müşteri ayrı bir Atlas kurulumudur: kendi
  sunucusu, kendi `var/atlas.db` SQLite dosyası, kendi yedekleri, kendi `.env` sırları
  (`APP_KEY` vb.) ve kendi modül seti. Kurulumlar arasında veri, oturum ve süreç paylaşılmaz.
- **Kurulum içinde çok şirket korunur:** Bir müşterinin birden çok tüzel kişiliği (şirketi)
  olabilir; ADR-0002'deki company_id izolasyonu ve kuralları aynen geçerlidir.
- **Faz 2 — barındırılan çok müşterili sistem (sonra):** Müşterilerin tek bir merkezi sistemde
  ayrı ayrı oturum açtığı model daha sonra ayrı bir ADR ile tasarlanır ve entegre edilir. Bugünkü
  kod buna engel olmayacak biçimde yazılır: müşteriye özgü değer koda gömülmez, her şey
  yapılandırma ve veritabanından gelir; company kapsamı ve Execution Context modeli korunur.
- **Sürüm ve güncelleme:** Her kurulum aynı kod tabanından aynı sürümü çalıştırır; modül
  güncellemeleri kurulum başına `modules:upgrade` ile, otomatik upgrade öncesi yedekle yapılır.
  Geri dönüş `db:restore` ile.
- **Operasyon:** Sağlık (`/health`, `ops:health`), metrikler ve loglar kurulum başınadır;
  merkezi izleme Faz 2 ile birlikte ele alınır.

## Sonuçlar

- SQLite (Faz A) bu model için doğal uyumdur: kurulum başına tek dosya, tek süreç, basit yedek.
- Bir müşterinin sorunu (yük, bozuk veri, hatalı modül) diğer müşterileri etkilemez.
- Çok sayıda kurulumun güncellenmesi ve izlenmesi operasyon yükü getirir; dağıtım betikleri ve
  merkezi sürüm takibi ihtiyaç doğdukça eklenir.
- Faz 2'de tek veritabanında birden çok müşteri gerekirse bu, ADR-0002'nin üzerine bir
  "müşteri (tenant)" katmanı ve büyük olasılıkla PostgreSQL (ADR-0007, RLS) gerektirir; o kararın
  kapsamıdır.

## Değerlendirilen alternatifler

- **Baştan çok müşterili SaaS:** Kimlik, faturalama, müşteri izolasyonu ve ölçek işlerini ilk
  sürüme taşır; ertelendi.
- **Tek sunucuda müşteri başına ayrı süreç ve veritabanı:** Faz 1'in bir dağıtım biçimi olarak
  mümkündür (aynı makinede birden çok kurulum); mimari açıdan müşteri başına kurulumla aynıdır.
