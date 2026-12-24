# ABYS tasarım ilkeleri

Mevcut arayüzün kuralları. Yeni ekran bunlara uyar; ikinci bir tasarım sistemi kurulmaz.
Kaynak: `src/app/globals.css` (renkler, yazı tipleri), `src/app/dashboard`, `src/components`.

## Görünüm

- **Zemin:** açık mavi-gri degrade. İçerik krem yüzeyli (`bg-abys-cream`, `border-abys-cream-border`) kartlarda durur.
- **Renk:** yalnızca `abys-*` değişkenleri; bileşene hex yazılmaz.
  - `navy`: başlık ve birincil düğme · `accent`: bağlantı · `muted`: ikincil metin
  - `critical`, `warning`, `info`, `healthy`: yalnızca durum bildirir, süs için kullanılmaz
- **Koyu tema:** `globals.css` içindeki ikinci değer setidir; seçim `abys_theme` çerezinde durur, varsayılan açıktır.
  Yeni ekran yalnızca `abys-*` ve `bg-white` kullanırsa kendiliğinden uyar. Baskı ve PDF hep açık renktir.
- **Yazı tipi:** sayfa başlığında `font-serif`, metinde `font-sans`, öne çıkan sayılarda `font-mono`. Dışarıdan
  yazı tipi indirilmez; uygulama çevrimdışı açılmalıdır.
- **Köşe:** kart `rounded-xl`, kutu ve düğme `rounded-lg`, etiket ve sekme `rounded-full`.

## Davranış

- Sayfa başlığı `PageHeader` ile gelir ve menüdeki adla aynıdır.
- Bir ekranda tek birincil düğme vardır.
- **Yükleniyor, boş, hata ve yetkisiz** ayrı durumlardır. Yükleme hatası boş liste gibi gösterilmez.
- Boş durum, sıradaki adımı söyler ve oraya götürür.
- Durum yalnızca renkle anlatılmaz; yanında metin bulunur.
- Tıklanan her şey gerçek `button` veya bağlantıdır. Pencereler `useDialogFocus` kullanır.
- 390 px genişlikte sayfa yatay kaymaz; geniş tablo kendi içinde kayar.

## Dil

- Yöneticiye konuşulur: kısa, düz cümle. Tablo adı, hata kodu ve model adı ekrana çıkmaz.
- Her metin TR ve EN birlikte eklenir. Tarih ve sayı seçilen dile göre biçimlenir.
