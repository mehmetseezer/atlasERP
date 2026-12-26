# ADR-0042: Dışarıya açık bağlantılar

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı crm, "Kapsam" (web formu ile aday oluşturma)

## Bağlam

Route'lar oturum ve şirket ister. Web formunu dolduran ziyaretçinin ikisi de yoktur. Şirketi ve formu adresin kendisi söylemelidir.

## Karar

**Route erişimini `publicLink` olarak bildirir.** `access: { publicLink: '<kayıt türü>' }` olan route'un yolunda `:token` bulunur.
Anahtar şirketi ve tek bir kaydı belirler; handler bu şirkette sistem kimliğiyle çalışır ve kaydı `ctx.linkedId` ile alır.
Bilinmeyen anahtar 404'tür.

**Anahtarı platform verir.** Modül komut içinde `ctx.publicLinks.issue` ve `revoke` çağırır. Anahtar 192 bit rastgeledir. Yenilenince
eski adres hemen kapanır. Zaten dağıtılan bir adres olduğu için düz saklanır.

**Bu route'larda oturum yoktur.** Bu yüzden CSRF denetimi dışındadırlar ve başka sitede çerçeve içinde açılabilirler. Bu iki
gevşeme yalnızca `publicLink` route'ları içindir.

**Gönderim sınırlıdır.** IP başına dakikada `PUBLIC_LINK_RATE_LIMIT_PER_MINUTE` (5) gönderim kabul edilir. Sayfalar arama
motorlarına kapalıdır.

## Sonuçlar

- Handler sistem kimliğiyle çalıştığı için yalnızca `ctx.linkedId` kaydına dokunmalı ve yalnızca bu iş için yazılmış komutu çağırmalıdır.
- Aynı ağdan çok sayıda ziyaretçi gelirse sınır yükseltilmelidir.
- Sınır ve gizli tuzak alan basit robotları keser; CAPTCHA yoktur.
- Kişiye özel belgeler (portal, teklif onayı) için süre ve giriş kuralı ayrıca kararlaştırılmalıdır.

## Değerlendirilen alternatifler

- **Şirket kodu ve form adını adrese yazmak:** adres tahmin edilir ve kapatılamaz.
- **API anahtarı ile gönderim:** anahtar sitenin kaynak kodunda görünür ve kullanıcının bütün yetkisini taşır.
