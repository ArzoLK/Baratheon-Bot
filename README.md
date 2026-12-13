# Baratheon · Discord botu ve Türkçe yönetim paneli

Bot ve panel aynı Render Web Service içinde çalışır. Panel, sunucu sahibi ve bot sahibi için Discord üzerinden tek kullanımlık giriş kodu üretir. Kodlar beş dakika geçerlidir. Parola ayarlamak gerekmez.

## Mevcut Render servisini güncelle

1. Otomatik dağıtım açıksa `main` dalındaki değişiklik yayına alınır. Kapalıysa Render’da **Manual Deploy → Deploy latest commit** seç. **Restart service** mevcut sürümü yeniden başlatır. [Render dağıtım seçenekleri](https://render.com/docs/deploys)
2. Discord’da **`/panel`** yaz. Bot yalnızca sana panel adresini ve giriş kodunu gösterir. Kodu panelde kullan. Adres görünmüyorsa Render servisinin HTTPS adresini aç.
3. Ses kanalına girip `/cal` komutunu kullan. `/ticket` doğrudan özel bir destek talebi başlatır. Herkese açık destek düğmeleri için panelde **Ticket’lar → Panel ayarları → Panel kanalı → Kaydet ve yayımla** seç.
4. **Sunucu ayarları** bölümünde koruma altındaki kanalları düzenleyebilen rolleri kontrol et. Eski botundaki kanal koruması ve otomatik üye atma ilk açılışta açıktır. Bot, işlem yapan üyeyi doğrulayamazsa kanala veya üyeye müdahale etmez.

## Render ayarları

- Mevcut Node servisi için `npm install` veya `npm ci` yeterlidir. Kurulum betiği Render’da yedek ses kaynağı için yt-dlp paketini yükler. Hem `npm start` hem de `node index.js` desteklenir. `.node-version` Node 24 sürümünü seçer. Render’da elle tanımlanmış eski bir `NODE_VERSION` varsa `24` kullan. YouTube paketi Node 24.15 ve üzerindeki 24.x sürümlerini destekler.
- Mevcut `TOKEN` korunur. `GUILD_ID` verilmezse botun bağlı olduğu tek sunucu algılanır. Birden fazla sunucuda `GUILD_ID` ile hedefi seç. Aynı token ile bir tane bot işlemi çalıştır. Slash komutları seçilen sunucuda güncellenir. Global komutlar silinmez.
- `PANEL_PASSWORD` isteğe bağlı ikinci bir giriş yoludur. En az 16 karakterlik benzersiz bir parola kullan. Parolayı bilen kişi tüm yönetim işlevlerine erişir. Oturumlar 8 saat geçerlidir. Bot yeniden başlayınca oturumlar ve kullanılmamış kodlar silinir.
- `STAFF_ROLE_IDS`, `LOG_CHANNEL_ID`, `NOTIFICATION_CHANNEL_ID` ve `CHANNEL_GUARD_ROLE_IDS` ilk ayarları belirler. Rol kimliklerini virgülle ayır. Kayıt oluştuktan sonra paneldeki değerler önceliklidir.
- `PORT` değerini Render sağlar. Sağlık kontrolü için `/health` kullanılabilir. Discord ve sunucu hazır olduğunda `ready` alanı `true` olur.
- Kalıcı depolama için `DATABASE_URL` veya bağlı bir diske işaret eden `DATA_DIR` kullan. Mevcut kayıtlar yalnızca geçici dosyadaysa dağıtımdan önce yedekle. Token, parola, veritabanı adresi, `.env` ve `data.json` dosyalarını GitHub’a yükleme.
- Yeni bir serviste istersen `render.yaml` ile Blueprint oluşturabilirsin. Bu dosya mevcut servisin ayarlarını kendiliğinden değiştirmez. [Render ortamı](https://render.com/docs/native-runtimes) · [Node sürümü](https://render.com/docs/node-version) · [yt-dlp bileşenleri](https://github.com/yt-dlp/yt-dlp/wiki/EJS)

## Discord izinleri

[Discord Developer Portal](https://discord.com/developers/applications) içinde uygulamanı seç. **Bot → Privileged Gateway Intents** altında **Server Members Intent** ve **Message Content Intent** seçeneklerini etkinleştir. Bunlar üye, rütbe, `!brth` ve ticket mesajları için kullanılır. [Discord’un intent açıklaması](https://docs.discord.com/developers/events/gateway#privileged-intents)

Botun sunucuya `bot` ve `applications.commands` kapsamlarıyla eklenmiş olması gerekir. Kullandığın özelliklere göre izin ver.

| İşlev | Gereken izinler |
| --- | --- |
| Mesajlar ve ticket dökümü | Kanalları Görüntüle, Mesaj Gönder, Mesaj Geçmişini Oku, Bağlantı Yerleştir, Dosya Ekle |
| Özel ticket’lar | Kanalları Yönet, Rolleri Yönet ve üstteki mesaj izinleri |
| Müzik | Ses kanalını görme, Bağlan ve Konuş |
| Tik ve rütbe | Rolleri Yönet. Bot rolünü dağıtacağı rütbelerin üstüne taşı. |
| Kanal koruması | Denetim Kaydını Görüntüle, Kanalları Yönet, Rolleri Yönet. Üye atma açıksa Üyeleri At. |

## Kalıcılık ve eski verilerin aktarılması

**Ücretsiz Render Web Service** 15 dakika gelen trafik almazsa uykuya geçebilir. O sırada bot komut alamaz veya müzik çalamaz. Yeniden başlatma, uyku ve dağıtım sırasında yerel dosyalar kaybolabilir. Ücretsiz Render Postgres veritabanının da süre sınırı vardır. Kesintisiz kullanım istiyorsan uyumayan bir servis ve uzun süreli depolama seç. [Render’ın ücretsiz plan koşulları](https://render.com/docs/free)

- `DATABASE_URL` varsa bot PostgreSQL’de `baratheon_v2` tablosunu oluşturur. Ayarlar, tikler, aktif toplantılar, açık ticket kimlikleri ve son kapanış kayıtları burada tutulur. Veritabanı açılamazsa sessizce geçici dosyaya geçmez.
- PostgreSQL yerine kalıcı disk kullanıyorsan `DATABASE_URL` alanını boş bırak ve `DATA_DIR` değerini bağlı diskin dizinine ayarla. Örneğin diski `/var/data` yoluna bağladıysan `DATA_DIR=/var/data` yaz. Diskin gerçekten bağlı olması gerekir.
- İkisi de yoksa uygulama çalıştığı dizinde `data.json` tutar. Bu seçenek yerel denemeye uygundur. Çalma sırası, aktif ses bağlantısı ve panel oturumları her yeniden başlatmada sıfırlanır.
- Panelde **Sunucu ayarları → Veri yedeğini indir** ile JSON yedeği alabilirsin. Bu dosya üye bilgileri içerir.

### İsteğe bağlı ilk aktarım

Sadece elinde eski bir `data.json` varsa kullan. Tek başına JavaScript kaynak dosyası üyelerin geçmiş kayıtlarını içermez.

1. Bilgisayarında Node.js 24 bulunan bir ortamda deponun yerel kopyasında yedeği `index.js` yanına `data.json` olarak koy.
2. Bu dizinde yerel bir `.env` dosyasına sadece `GUILD_ID` ve bilgisayarından erişilebilen **harici** `DATABASE_URL` değerlerini yaz. Her satır `ANAHTAR=değer` biçiminde olsun. Bağlantının erişim ve SSL ayarları için veritabanı sağlayıcının talimatlarını izle.
3. Bu dizinde `npm ci` ve ardından `node --env-file=.env aktar.js` çalıştır. Araç önceden oluşturulmuş bir sunucu kaydının üzerine yazmaz. Yeni veritabanında aktarım bittiğinde aynı veritabanını Render’a bağla.
4. Dosya modunda aynı işlem için `data.json` yedeğini `DATA_DIR` dizinine bot çalışmadan önce koyman yeterli.

## Müzik

**Müzik → Müzik ayarları** bölümünden DJ rolünü, komut kanalını, izin verilen ses kanalını, kaynakları, varsayılan sesi, parça sınırını ve boşta bekleme süresini seç. Ses kanalını serbest bırakırsan panelde parça eklerken hedef kanalı seçebilirsin.

- `/cal sarki:...` ile şarkı adı, YouTube videosu veya herkese açık bir `youtube.com/playlist?list=...` bağlantısı gönder. Şarkı adı girersen ilk sonuç çalar. Liste, sırada kalan yer kadar parça ekler. Videoya eklenmiş liste parametresi tek videoyu çalar. Panelde de aynı bağlantıları kullanabilirsin.
- `/ara sarki:...` ile ilk üç YouTube sonucunu görüp düğmeyle seçim yapabilirsin. Çalan şarkının duyurusunda duraklatma, devam, atlama ve durdurma düğmeleri bulunur. Eski parçanın düğmeleri yeni parçaya etki etmez.
- `/cal dosya:...` ile Discord’a yüklediğin ses dosyasını seç. Panelden Discord ses dosyasının bağlantısını da yapıştırabilirsin. MP3, WAV, OGG, FLAC, M4A, WebM ve Opus kabul edilir.
- `/cal` kendi yanıtında bağlantı, arama, oynatma ve hata durumlarını gösterir. Ses yoksa sıra boşken `/sestest` veya panelde **Ses testi** ile iki kısa nota çal. Test YouTube, yt-dlp ve FFmpeg kullanmadan aynı Discord oynatıcısından geçer ve gönderilen ses paketi sayısını gösterir. Bot, kanala girerken görünen susturma bilgisine dayanarak çalmayı durdurmaz veya sırayı temizlemez. Ses testi sırasında Discord aynı kanal ve oturum için sunucu susturmasını doğrularsa test sonucuna bir not ekler. Bot sunucunun susturma ayarını değiştirmez.
- `/duraklat`, `/devam`, `/atla`, `/durdur`, `/ses`, `/sira`, `/karistir` ve `/tekrar` desteklenir. Panelde sıradaki parçaları yukarı taşıyabilir veya çıkarabilirsin. `/durdur` tüm sırayı temizler ve kanaldan çıkar.
- DJ rolü seçildiğinde oynatma kontrolleri DJ ve yönetim içindir. Herkese parça ekleme iznini ayrıca açabilirsin. Discord’dan müdahale eden kişinin botla aynı ses kanalında olması gerekir.
- Arama, YouTube eklentisi ve kuyruk [Malexion/Rhythm-Bot](https://github.com/Malexion/Rhythm-Bot/tree/881ca62e3afa99146c14fda69b747ba3aecdf76b) projesinden Discord.js 14 için uyarlandı. [MIT lisansı](RHYTHM-BOT-LICENSE) depoya dahildir. Bot `yt-search` ile arama yapar, aynı başlıktaki sonuçlar arasında resmî klibe öncelik verir ve `@distube/ytdl-core` ile sesi açar. Teknik bir hatada yt-dlp yedeği vardır. YouTube bot doğrulaması isterse veya istek sınırına ulaşırsa yedek kaynaklar açıkken beş dakika boyunca YouTube’dan ses almayı tekrar denemez. Bu sürede şarkı adını ve sanatçıyı bulmak için arama yapabilir.
- **Müzik → Müzik ayarları** sayfasında [Audius](https://docs.audius.co/api/) ve SoundCloud’u ayrı ayrı açıp kapatabilirsin. YouTube sesi açılmazsa bot sırasıyla bu kataloglarda şarkının tam sürümünü arar. Arama metni veya videonun başlığı açık olan yedek kaynaklara iletilir. Uygun görünen ilk kayıt açılamazsa kaynak başına iki kayıt daha denenir. Eşleştirme başlık ve sanatçı bilgisine dayanır, farklı bir kayıtla eşleşme ihtimali vardır. Çalma başladıktan sonra sağlayıcı değişmez. `https://soundcloud.com/sanatci/parca` bağlantısı doğrudan o kaydı çalar.
- Tam sürüm bulunamazsa Discord’da mevcut YouTube bağlantısı gösterilir. **YouTube’da aç** düğmesi videoyu kendi cihazında açar. Audius’ta alternatif sürümler bulunduysa bot en fazla ikisini ayrı düğmelerle sunar. **1. sürümü çal** veya **2. sürümü çal** seçildiğinde o sürüm ses kanalındaki sıraya girer. Düğmeler on dakika geçerlidir. Ses kanalı ve DJ izinleri seçim anında tekrar denetlenir.
- Render kayıtlarında `discord ready` ses bağlantısının kurulduğunu, `pcm` sesin çözüldüğünü, `discord playing packets=...` oynatıcının ses paketlerini göndermeye başladığını gösterir. Bu sayaç dinleyicinin cihazına teslimi doğrulamaz.
- Render kayıtlarındaki `[Müzik]` satırında kaynak, araç ve hata türü görünür. `auth` oturum gereksinimi, `denied` erişim reddi, `limit` istek sınırı, `network` zaman aşımı, `match` uygun kayıt bulunamaması, `install` eksik araç anlamına gelir. YouTube ve SoundCloud’un erişim kısıtlamaları çalmayı etkileyebilir. Discord dosya bağlantılarının süresi dolabilir. Yalnızca paylaşma hakkın olan içeriği kullan.
- Ses kanalı bağlantısı kurulamıyorsa Discord izinlerini ve barındırma ortamının giden UDP erişimini kontrol et. [Discord ses bağlantıları](https://docs.discord.com/developers/topics/voice-connections) ve [discord.js ses paketi](https://discordjs.dev/docs/packages/voice/main)

## Ticket

1. Discord’da isteğe bağlı bir destek rolü, destek mesajı için yazı kanalı, isteğe bağlı kategori ve sadece ekibin görebildiği ayrı bir kayıt kanalı oluştur.
2. **Ticket’lar → Panel ayarları** sayfasında **Yeni talep kabul et** seçeneği ilk açılışta açıktır. Panel kanalını seç. Destek rolü seçmezsen yalnızca talep sahibi, bot ve Discord yöneticileri kanalı görür. 1–5 konu gir. Başlığı, açıklamayı, renkleri, düğme yazısını, kanal adı ön ekini, sınırı ve karşılama mesajını düzenle. `{uye}`, `{konu}` ve `{no}` alanları otomatik dolar.
3. **Kaydet ve yayımla** ile mesajı gönder. Aynı kanalda yeniden yayımlamak mevcut panel mesajını günceller. **Kaydet** ayarları saklar. Görünür mesajdaki değişiklikler için yeniden yayımla.
4. Üyeler düğmelerle veya `/ticket` ile talep açar. Kanalı üye, bot, seçilen destek rolü ve Discord yöneticileri görebilir. Panel parolasını bilen yönetici son 40 mesajı okuyup yanıt verebilir. Destek rolü değişiklikleri yeni taleplere uygulanır.
5. Ekibin talebi üstlenebilir. `/ticket-panel` panel yayımlar. `/ticket-kapat` veya **Kapat** onaydan sonra kanalı siler. Döküm açıksa son 100 mesajın metni ve ek dosya adları kayıt kanalına gönderilir. Kayıt başarısız olursa kanal açık kalır. Eklerin içeriği arşivlenmez.

## Diğer sistemler

- **Tik ve rütbe** sayfasından üye kimliğiyle tik ekle, sil veya terfi ver. Orijinal rütbe adları ve eşikleri `index.js` içindeki `RANKS` tablosunda korunur. Elle verilen rütbe tik değişince sabit kalır.
- **Toplantılar** sayfasından Türkiye saatine göre ses kanalı yoklaması planla ve bitir. Mevcut Discord toplantı komutların da çalışır.
- **Bildirimler** sayfasından YouTube ve TikTok hesaplarını, kontrol aralığını ve kanalı ayarla. İstersen manuel paylaşım yap. Sosyal medya sitelerinin erişim sınırlamaları otomatik kontrolleri etkileyebilir.
- `!brth`, eski tik ve liderlik komutları korunur. **Sunucu ayarları** sayfasından etiket, roller, koruma ve genel kayıt kanalını değiştirebilirsin.

## Yerel kontrol

Node.js 24 ile `npm ci` ve `npm run check` çalıştır. FFmpeg bulunamazsa ses dönüştürme testi atlanır. Yerel müzik için FFmpeg ve yt-dlp kurup gerekirse `FFMPEG_PATH` ve `YTDLP_PATH` tanımla. Yerelde `node --env-file=.env index.js` çalıştırabilirsin. Canlı bot çalışırken aynı token ile ikinci bağlantı açma.
