# Beach Empire (Sahil İmparatorluğu) — çalışma notları

**Oyun tamamen İngilizce** (diyalog, UI, menüler). Türkçe metin ve altyazı yok.

Mobil (Android) 3. şahıs oyun. Three.js r160 + Android WebView (WebViewAssetLoader, https://appassets.androidplatform.net/assets/).
Her push'ta GitHub Actions APK'yı derler → Release `latest` → sabit link:
https://github.com/batuhan20052017-lab/sahil-oyunu/releases/download/latest/SahilImparatorlugu.apk

## Yapı
- `app/src/main/assets/js/engine.js` — renderer, gün saati (TOD), dokunmatik kontroller (GTA SA tarzı), kamera, karakter (Char), dövüş, ses, UI, diyalog
- `world.js` — Key West prologue haritası, prop'lar, ateş, marker
- `items.js` — 7 slot hotbar envanter (Schedule 1 tarzı), sopa/tabanca, hedef kilitleme
- `prologue.js` — hikaye scripti. Test için URL hash: `#fight` (gece baskını), `#drive` (final)
- Modeller: Quaternius CC0 (models/LICENSE-Quaternius.txt). Kemik adları noktasız: `WristR`, `UpperLegL`...

## Oyun tasarımı (Batuhan)
- Prologue: Key West 1986, Sam'in ekibi (Tony, Big Mike, Rico), gym, Tony sopa+silah verir, gece Corleone Beach Club baskını, kaybedilir, Sam ile Miami'ye kaçış.
- Miami (Bölüm 1, henüz yok): boş sahil + büyük yeşil alan (otel zinciri), kulübe, Walmart-çakması market, kara borsa (20:00-04:00), Corleone haracı %30 vs savaş, işçiler/günlük maaş, upgrade, sahildeki kavgalar (müşteriler sadece yumruk, Corleone silahlı).
- His: GTA SA mobile kontroller, Schedule 1 havası, yüksek FPS, tatlı low-poly.
