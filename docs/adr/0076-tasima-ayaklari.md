# ADR-0076: Birden çok araçla taşınan iş ayaklara bölünür

- **Durum:** Öneri
- **Tarih:** 2027-01-01
- **Kaynak:** Modül Kitapçığı, `logistics`

## Bağlam

Bir iş tek sefere bağlıydı. Gerçekte yük önce depoya çekilip ertesi gün başka araçla gider, araç yolda bozulunca yük aktarılır, büyük yük iki araca bölünür, kabul edilmeyen mal geri döner. Bunlar ayrı işler olarak açılınca kâr bölünüyor ve depoya çekme işi boşuna fatura bekliyordu.

## Karar

1. Ayak, `logistics_orders` tablosunda ana işe bağlı (`parent_id`) alt iştir. Araç atama, teklif, sefer, belge denetimi, depo kaydı ve şoför bağlantısı ayakta olduğu gibi çalışır.
2. Ana iş müşteriyi, satış fiyatını ve faturayı taşır. Durumu, maliyeti ve kârı ayaklarından hesaplanır; elle değişmez.
3. Ayak üç türdür: teslimat (`main`), depoya çekme (`collect`), dönüş (`return`). Satış yalnızca teslimat ayaklarına dağılır ki seferin kârı da görünsün.
4. Bölünmeyen iş için hiçbir şey değişmez; ayak yalnızca gerektiğinde açılır.
5. Teslim sonucu (tam, eksik, hasarlı, kabul edilmedi) hem durakta hem işte tutulur.

## Sonuçlar

- Listeler, raporlar ve müşteri ekranı yalnızca ana işi, araç planlama ekranları yalnızca ayakları sayar; yeni sorgu bu ayrımı gözetmelidir.
- Bekleme, hamaliye, iptal ve depolama ücretleri bu kararın dışındadır; sonraki dilimde ana işe eklenir.

## Değerlendirilen alternatifler

- **Ayrı ayak tablosu:** atama, teklif, depo ve şoför akışları ikinci kez yazılırdı.
- **Bir işe birden çok sefer bağlamak:** her seferin taşıdığı durak ve mal belirsiz kalırdı.
- Dynamics 365 de rotayı ayaklara böler; her ayağın taşıyıcısı ve ücreti ayrıdır.
