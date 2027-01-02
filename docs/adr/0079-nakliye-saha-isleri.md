# ADR-0079: Nakliyede saha işleri

- **Durum:** Öneri
- **Tarih:** 2027-01-02
- **Kaynak:** Modül Kitapçığı, `logistics`

## Bağlam

Müşteri "yüküm nerede" diye arar, nakliyeciye iş telefonla anlatılır, hasar ve eksik mal defterde kalır. Canlı konum için takip cihazı, U-ETDS ve e-İrsaliye için firmanın kendi hesabı gerekir; bunlar henüz yok.

## Karar

1. Müşteri takip sayfası ADR-0042 bağlantısıdır, `logistics.order` kaydına bağlanır. Sayfaya ne çıkacağını tek sorgu belirler; tutar ve nakliyeci o sorguda yoktur.
2. Konumu şoför telefonundan, kendi isteğiyle gönderir. Son konum seferde tutulur, geçmiş tutulmaz, sefer kapanınca silinir. Şoför sayfası bunun için tek bir betik taşır. Konum izni yalnızca dışarıya açık bağlantılarda açılır, bu sayfalarda kamera kapanır.
3. Taşıma talimatı ve teslim tutanağı platformun PDF'iyle basılır, saklanmaz. Taşıma irsaliyesi (VUK 209) değildir, üstünde yazar.
4. Hasar ayrı kayıttır ve sefer kârına karışmaz. Nakliyeciden alınacak tutar finansta satış faturası taslağı açar.
5. Tehlikeli madde tek alandır: UN numarası. U-ETDS'ye bağlanılmaz, bildirim numarası elle yazılır.
6. Fazla yük ve çakışma uyarıdır, işi durdurmaz. Kendi aracın kapasitesi filoda tutulur.

## Sonuçlar

- Konum kendiliğinden yenilenmez; takip cihazı bağlanınca aynı alanları besleyebilir.
- Hasar bedelinde KDV mali müşavirce kararlaştırılır; taslak KDV'siz açılır.

## Değerlendirilen alternatifler

- **Hasarı sefer giderine yazmak:** kâr, hasar kesinleşmeden değişirdi ve karşılanan kısım görünmezdi.
- **Sayfa açıkken sürekli konum almak:** telefon ekranı kapanınca durur, şoförü izlenmeye zorlar.
