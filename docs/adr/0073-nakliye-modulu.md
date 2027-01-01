# ADR-0073: Nakliye ayrı modüldür; iş ile sefer ayrı kayıttır

- **Durum:** Öneri
- **Tarih:** 2027-01-01
- **Kaynak:** Modül Kitapçığı, `logistics`

## Bağlam

Lojistik firması müşterinin yükünü kendi aracıyla, yetmezse piyasadan bulduğu araçla taşır. Hangi araçta ne kazandığını, dışarıdan gelen aracın ve şoförün belgelerinin geçerli olup olmadığını bilmek ister. `fleet` kendi araçlarını bilir ama yükü, müşteriyi ve dış aracı bilmez; `purchase` siparişi nakliyeyi alabilir ama satışla eşleştirmez.

## Karar

1. Nakliye `logistics` modülüdür; `fleet`, `contacts` ve `finance`e bağlıdır, onlar bu modülü bilmez.
2. Müşterinin talebi (taşıma işi) ile yola çıkan araç (sefer) ayrı kayıttır. Parsiyelde bir sefer birden çok iş taşır, maliyet satış tutarı oranında bölünür.
3. Dış araç `fleet`e yazılmaz. Nakliyeci bir caridir; aracı ve şoförü bu modülde durur.
4. Belge denetimi tek yerde yapılır. Kendi aracın muayene ve sigortası `fleet`ten okunur, diğer bütün belgeler (şirket, sürücü SRC, nakliyeci, dış araç, dış şoför) `logistics_documents`tadır. Süresi geçen belge çıkışı durdurur, eksik belge yalnızca görünür.
5. Şoför ve nakliyeci kullanıcı açmadan, sefere özel bağlantıdan bildirim yapar (ADR-0042). Sefer kapanınca bağlantı iptal edilir.
6. Rota haritası Google Maps Embed API ile sefer ekranına gömülür. Anahtar şirket ayarıdır ve sayfada görünür; Google tarafında site adresiyle kısıtlanır. CSP'de yalnızca `https://www.google.com/maps/embed/` çerçevesine izin verilir.

## Sonuçlar

- Filodaki araç kartı ve hatırlatmaları değişmedi; aynı tarih iki yerde tutulmaz.
- Dışarıya açık sayfa dosya kabul etmediği için teslim evrakının fotoğrafını kullanıcı ekler.
- Mal sahibi bazında depo, tarife ve U-ETDS bu modülün üstüne sonraki dilimlerde eklenir.

## Değerlendirilen alternatifler

- **Dış araçları `fleet`te "kiralık" olarak tutmak:** şirketin araç sayısını, giderlerini ve MTV takibini bozardı.
- **Satış siparişi ve satın alma siparişiyle yürütmek:** yükleme, teslim, araç ve belge bilgisi serbest metinde kalır, parsiyel maliyet bölünemezdi.
- **Haritayı OpenStreetMap ile çizmek:** adresten koordinat ve yol hesabı için ayrı servis kurmak ya da ticari kullanımı sınırlı açık sunuculara bağlanmak gerekirdi.
- **Nakliyeciye kullanıcı hesabı vermek:** tek seferlik çalışan şoför için kurulum yükü çoktur.
