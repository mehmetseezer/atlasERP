# ADR-0021: Çek ve senet bordro modeli

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Modül Kitapçığı 16 (finance), "Çek/senet" durum makinesi, iş kuralları 7, 10, 11, 14, kabul 7; Modül Kitapçığı 17
  (accounting), iş kuralı 5

## Bağlam

Kitapçık çek ve senet için kart, hareket ve bordro tablolarını, durumları ve bordro türlerini verir. Şunları açık bırakır:
bordronun tahsilat/ödeme kaydıyla ilişkisi, taslak bordronun satırları, ciro edilmiş çek karşılıksız çıkınca kimin borçlanacağı,
dövizli çekin hangi kurla izleneceği ve muhasebeye kaç fiş gideceği.

## Karar

**Bordro belgenin kendisidir.** Çek alma ya da verme için ayrıca tahsilat/ödeme açılmaz; cari hareketi bordro yazar. Durum
yalnızca bordro kesinleşince değişir. Bordro tek yön (alınan, verilen), tek tür (çek, senet), tek işlem ve tek para birimidir;
Türkiye'deki "çek giriş", "cari ciro", "bankaya tahsile verme" bordrolarının karşılığıdır.

**Değerin yeri.** Her durumda evrakın değeri tek bir yerdedir: caride (alınmadan önce, karşılıksız, iade), ciro edilen caride,
bizde (portföy, tahsil, teminat; verilen evrakta borç senedi) ya da kasa/bankada. Geçiş, değeri eski yerinden yeni yerine taşır.
Cari hareket, banka hareketi ve muhasebe fişi aynı kuraldan çıkar; her bordro türü için ayrı kayıt kodu yazılmaz.

| Alınan evrak | Cari hesap | Muhasebe |
| --- | --- | --- |
| Alış | müşteri alacak | 101 (senette 121) / 120 |
| Ciro | ciro edilen borç | 320 / 101 |
| Tahsile, teminata verme | – | tahsil ya da teminat hesabı / portföy hesabı |
| Tahsil | – | 102 ya da 100 / evrakın hesabı |
| Karşılıksız | müşteri borç; cirodaysa ciro edilen alacak | 120 / evrakın hesabı ya da 320 |

Verilen evrak bunun tersidir: verişte 320 / 103 (senette 321), ödemede 103 / 102.

**Kapatma.** Alınan ve verilen evrak tahsilat gibi açık faturaları FIFO ile kapatır. Karşılıksız ve iade, kapanmış faturayı
yeniden açmaz; vadesi evrakın vadesi olan yeni bir açık kalem yazar. Sonraki tahsilat bu kalemi fatura gibi kapatır. Evrakın
kapatılmamış kendi alacağı varsa önce onunla kapanır.

**Kur.** Dövizli evrak alış ya da veriş tarihindeki kurla defterde kalır, sonraki bütün geçişler bu kuru kullanır. Böylece
karşılıksız çek cari hesapta tam olarak geri döner. Kur farkı dönem sonu değerlemesinin konusudur.

**İptal.** Yalnızca evrakın son hareketi olan bordro iptal edilir. Cari ve banka defterine ters kayıt yazılır, evrak bir önceki
hareketteki durumuna döner.

**Olay.** Kitapçıktaki `finance.instrument-moved.v1` yerine bordro başına `finance.instrument-slip-posted.v1` ve
`finance.instrument-slip-cancelled.v1` yayımlanır; her evrakın eski ve yeni durumu olayın içindedir. Muhasebe bordro başına tek
fiş keser ve iptalde onu ters çevirir. Kitapçığın `*-posted` / `*-cancelled` ad kuralına da uyar.

**Tahsil ve teminat hesabı.** Kitapçık "alt hesap" der, hesap planı yalnızca ana hesaplarla gelir. Portföy, tahsil ve teminat
ayrı hesap rolleridir; varsayılanı üçünde de 101'dir (senette 121). İki taraf aynı hesaba düşerse fiş kesilmez, olay "kapsam
dışı" görünür. Şirket 101'in altına hesap açıp kuralı değiştirince fiş oluşur.

**Şifreleme (ADR-0017).** Keşideci VKN/TCKN'si, hesap numarası ve karekod içeriği şifreli kolondur. Olayda, listede ve dışa
aktarmada yer almaz, yalnızca evrakın kendi ekranında görünür.

## Kitapçığın boş bıraktığı yerler

| Konu | Seçim | Örnek alınan |
| --- | --- | --- |
| Portföyden doğrudan tahsil | Var; senet elden, çek gişeden tahsil edilir | Türkiye uygulaması |
| Bankadan, cirodan ya da karşılıksızdan geri alma | `to_portfolio` bordrosu eklendi (durum makinesindeki `portfolio` dönüşleri) | Türkiye uygulaması |
| Verilen evrakın iadesi | `issued` ve `bounced` → `returned` | Türkiye uygulaması |
| Karşılıksızda faturanın yeniden açılmaması | Yeni açık kalem | Türkiye uygulaması; D365 ödemeyi iptal edip faturayı açar |
| Geçmiş tarih | Bordro, evrakın son hareketinden önceye tarihlenemez | D365 |
| Risk | Elimizdeki evrak tahsil edilene kadar, ciro edilen vadesine kadar sayılır | Türkiye uygulaması |
| Mükerrer kayıt | Alınan çekte banka + seri no, verilen çekte hesap + seri no, senette cari + seri no | Kitapçık kural 10 |

## Sonuçlar

- Protesto, banka komisyonu ve teminat kredisi bağı kapsam dışıdır; masraf banka fişiyle girilir.
- Evrak tahsile verildikten sonra alt hesap kuralı değişirse o evrakın çıkışı yeni hesaptan yazılır; kural baştan tanımlanmalıdır.
- `finance_partner_ledger` ve `finance_money_moves` yeni belge türleri için yeniden oluşturulur (SQLite `CHECK` değiştiremez).

## Değerlendirilen alternatifler

- **`cheque` yöntemli tahsilat + evrak kartı:** aynı işlem iki belgeye yazılır, iptalde ikisinin uyumunu korumak gerekir.
- **Karşılıksızda eski kapatmayı geri almak:** kapanmış dönemin yaşlandırması sonradan değişir; çeke bağlı borç faturaya karışır.
- **Evrak başına olay ve fiş:** 40 çeklik bordro 40 fiş üretir; defterde bordro izlenemez.
