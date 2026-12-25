# ADR-0017: Kimlik ve banka bilgilerinin şifrelenmesi

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Mimari Kitapçığı v2.1 Bölüm 8.9; Modül Kitapçığı Bölüm 02 kural 7

## Bağlam

TCKN, IBAN ve hesap numarası önce yalnızca personel ve cari kartında şifreliydi. Aynı bilgi e-Belge, fatura, şirket banka
hesabı ve transferde açık metindi; olay, iş kuyruğu ve tekrar koruması tablolarına da kopyalanıyordu. Veritabanı dosyasını
ya da bir yedeği ele geçiren bunların hepsini okuyabilirdi. Builder'da böyle bir alan türü yoktu, her modül elle yazıyordu.

## Karar

**Hangi kolon.** TCKN taşıyabilen kolon, içinde VKN de bulunsa bütünüyle şifrelenir. Yalnızca tüzel kişi VKN'si tutan kolon
(cari ve şirket vergi no) açık kalır: gizli bilgi değildir ve baştan aramayla kullanılır. Numarayı içeren metinler de
(UBL-TR XML'i, faturadaki vergi profili kopyası) şifrelenir; adres kopyası açık kalır.

**Tek altyapı.** Şifreleme `data.table(..., { sealed })` tanımıdır. Tablo geçidi yazarken şifreler, okurken açar; tam eşitlik
araması kör indeks kolonundan yapılır. Benzersizlik de indeks kolonuna kurulur. Modül kendi şifreleme kodunu yazmaz.

**Kimlik taşınmaz.** Olay, iş yükü, adres, hata metni ve denetim kaydı numara yerine kayıt kimliği taşır; numarayı isteyen
sorguyla okur. Tekrar koruması komut sonucunu sakladığı için bu sonuç da şifrelenir.

**Builder: `secret(tckn | iban | text)`.**

- Sözleşme (DTO) yalnızca maskeli değeri taşır. Açık değeri ayrı izinli `Reveal<Kayıt>` döndürür. Bu bir sorgu değil
  komuttur: görüntüleme aynı işlemde denetim kaydına yazılır, kayıt yazılamazsa değer de dönmez.
- Güncellemede maskeli değer "değişmedi" demektir. Böylece kaydı okuyup geri yazan form, API istemcisi ve içe aktarma açık
  değeri görmeden çalışır. Maske kayıttakiyle uyuşmuyorsa hata verir; maske hiçbir zaman değer olarak saklanmaz.
- Değişiklik geçmişine değer ya da maske değil, yalnızca alanın değiştiği yazılır.
- Gizli alan olaya, başka modülün komutuna, düğme kutusuna, hazır kayda, satıra ve ayara konamaz; üretici reddeder.
- Metin alanı gizliye çevrilebilir, gizli alan metne çevrilemez.

e-Belge, fatura ve banka hesabı ekranları açık değer göstermeyi sürdürür: numara belgenin zorunlu içeriğidir ve ekranlar
kendi izinleriyle korunur. Maske yalnızca builder alanının ve personel kartının davranışıdır.

## Sonuçlar

- Şifreli kolonda baştan arama ve sıralama yapılamaz; mükellef ve belge listesi tam numarayla süzülür.
- Anahtar (`ATLAS_FIELD_KEYS`, yoksa `APP_KEY`) kaybolursa değerler geri getirilemez ve modül açılmaz. Anahtar yedeği
  veritabanı yedeğinden ayrı saklanmalıdır.
- Açık değerler modül açılırken şifrelenir; geri çeviren bir adım yoktur, eski sürüme ancak yedekten dönülür.
- Eski yedeklerde, SQLite'ın boşalan sayfalarında (`VACUUM` çalışana kadar), teslim edilmiş olay ve işlerde (7 gün) ve eski
  denetim kayıtlarında açık değer kalabilir. Denetim zinciri değiştirilemez olduğu için geriye dönük temizlenmez.
- Şifreleme veritabanı dosyasını ve yedeği korur; uygulama sunucusunu ele geçirene karşı korumaz.

## Değerlendirilen alternatifler

- **Veritabanı dosyasını bütünüyle şifrelemek (SQLCipher):** çalışan sistemde ve dışa alınan kopyada koruma sağlamaz, sürücü değişir.
- **Yalnızca TCKN satırlarını şifrelemek:** aynı kolonda iki biçim; benzersizlik ve arama iki yoldan yazılır.
- **Açık değeri sorguyla vermek:** sorgu denetim kaydı yazmaz; personel kartındaki iki adımlı çözüm (önce komut, sonra kısa
  süreli izinli sorgu) her modülde önbellek gerektirir.
- **Verilmeyen alanı "değişmedi" saymak:** öbür alanlarda verilmeyen değer temizlenir; aynı komutta iki kural olurdu.
