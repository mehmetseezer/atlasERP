# ADR-0029: Muayenenin kontrol planı ve örnekleme

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Modül Kitapçığı 28 (Kalite), iş kuralları 1, 4 ve 8

## Bağlam

Plan zamanla değişir; geçmiş muayenenin hangi limitle değerlendirildiği denetimde gösterilebilmelidir. Aynı mal için birden çok plan
varsa hangisinin geçerli olduğu belli olmalıdır.

## Karar

- Muayene açılırken planın özellikleri, limitleri, numune büyüklüğü ve kabul sayısı muayeneye kopyalanır. Planın sonradan değişmesi
  açılmış muayeneyi etkilemez.
- Aynı nokta ve kapsamda (ürün, kategori, tedarikçi, iş merkezi) tek etkin plan olabilir. Seçim sırası: ürün ve tedarikçi, ürün,
  kategori ve tedarikçi, kategori. Kategoride en yakın üst kategori önce gelir.
- Lot takipli üründe her lot ayrı muayenedir; seri takipli üründe satır tek muayenedir ve reddedilen seriler tek tek seçilir.
- AQL tabloları kod içinde sabit değildir. Hazır tablolar (AQL 1,0, 2,5 ve 4,0) düğmeyle eklenir ve kullanıcı tarafından düzenlenir.
- Tedarikçi red oranı karar tarihinin ayına göre hesaplanır; her kararda ayın güncel toplamı yayımlanır. Olay tekrar gelse de alıcıda
  sonuç değişmez.

## Sonuçlar

- `contacts` zorunlu bağımlılıktır; tedarikçi ve müşteri bağlantısı ona dayanır.
- Hazır AQL tablolarının değerleri kullanılmadan önce şirketin elindeki ISO 2859-1 nüshasıyla karşılaştırılmalıdır.

## Değerlendirilen alternatifler

- **Plana sürüm vermek:** aynı sonucu verir, ama kullanıcıya sürüm yönetimi yükler.
- **En son oluşturulan planı seçmek:** kullanıcı hangi planın geçerli olduğunu göremezdi.
