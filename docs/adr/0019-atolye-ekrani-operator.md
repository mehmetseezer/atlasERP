# ADR-0019: Atölye ekranı kullanıcı oturumunda çalışır, operatör kartla tanınır

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Modül Kitapçığı manufacturing ("Atölye ekranı", "atölye ekranı oturum biçimi"); D365 production floor execution

## Bağlam

Atölyedeki dokunmatik ekranı birden çok kişi kullanır; her operatörün ERP hesabı olmayabilir. İşi kimin yaptığı yine bilinmelidir.

## Karar

- Ekran `manufacturing.shopfloor.operate` izinli bir kullanıcının oturumunda açılır. Yetki bu kullanıcınındır.
- Ayar iki biçim sunar: oturumdaki kullanıcı (D365 "Single worker") ya da kart okutma. Kartla tanınan `manufacturing_operators`
  kaydı yalnızca kimliktir, yetki vermez; operasyona `operator_id` olarak yazılır.
- Ekran yeni kural içermez: iş emri ekranıyla aynı komutları çağırır (operasyon, tüketim, üretim bildirimi).
- Barkod okuyucu klavye gibi davranır; tek okutma alanı sırasıyla operatör kartını, iş emri numarasını ve malzeme kodunu/barkodunu tanır.

## Sonuçlar

- Kart bir güvenlik sınırı değildir; bu yüzden PIN eklenmedi. PIN gerekirse operatör kaydına eklenir, komutlar değişmez.

## Değerlendirilen alternatifler

- **Her operatöre kullanıcı hesabı:** paylaşılan ekranda her işlemde oturum değiştirmek gerekir.
