# Beach Empire (Sahil İmparatorluğu) — çalışma notları

**Oyun tamamen İngilizce** (diyalog, UI, menüler). Türkçe metin ve altyazı yok.

Mobil (Android) 3. şahıs oyun. Three.js r160 + Android WebView (WebViewAssetLoader, https://appassets.androidplatform.net/assets/).
Her push'ta GitHub Actions APK'yı derler → Release `latest` → sabit link:
https://github.com/batuhan20052017-lab/sahil-oyunu/releases/download/latest/SahilImparatorlugu.apk

## Yapı (app/src/main/assets/js)
- `core.js` — paylaşılan durum `G`, zamanlayıcılar, `groundY` (zemin yüksekliği: kum eğimi + `addFloor` platformları), collider'lar
- `gfx.js` — renderer, gökyüzü shader'ı, gün saati presetleri (`TOD`), post-processing (HDR + bloom + renk; `?ldr` ile LDR testi), dinamik çözünürlük, GFX HIGH/LOW
- `toon.js` — karakterler: ortak iskelet/animasyon (`models/Male_Casual_2.glb` = `ASSETS.rig`) üzerine prosedürel tek parça skinned mesh (yuvarlak uzuvlar, büyük kafa, canvas'a çizilen yüz + kumaş deseni). `LOOKS` = kadro, `corleoneLook()`, `beachgoerLook()`. Yeni karakter = yeni look objesi; `new Char('sam')` ya da `new Char(lookObj)`
- `fx.js` — parçacıklar, kan + decal, kafa üstü can barı, hasar sayıları, vuruş flaşı, mermi izi, ateş
- `engine.js` — girdi (GTA SA tarzı), kamera, `Char`, dövüş, AI, ses, HUD, hedef göstergesi (`marker`), ana döngü
- `world.js` — `Batch` (statik objeleri vertex-renkli birkaç mesh'e pişirir), zemin/deniz shader'ı, prop'lar, Key West, sonsuz otoyol
- `items.js` — 7 slot hotbar, sopa/tabanca, hedef kilitleme. `GRIP` = silahın eldeki duruşu
- `prologue.js` — hikaye scripti. Test için URL hash: `#gym`, `#fight` (gece baskını), `#drive` (final)
- Çevre modelleri: Quaternius CC0 (models/LICENSE-Quaternius.txt). Kemik adları noktasız: `WristR`, `UpperLegL`... (iskelet T-pose, +z'ye bakar)

## Performans kuralları (Redmi Note 12 Pro'da v0.3 kasmıştı)
- Varsayılan mod post-processing'siz (GFX: SHARP/BALANCED/FAST = sadece çözünürlük). HDR bloom zinciri yalnızca `BLOOM` modunda, isteğe bağlı.
- PointLight yok (piksel başına pahalı; ayrıca oyun içinde ışık eklemek bütün shader'ları yeniden derletir → donma). Parlama için additive sprite/zemin lekesi kullan.
- Shader'da piksel başına noise hesaplama yok; `noiseTex` örnekle.
- Gölge: BasicShadowMap (1 örnek; PCF 17 örnek alıyor), 2048, iki karede bir güncellenir. Karakter başına 1 draw call; uzak/kamera arkası karakterler gizlenir ve animasyonları çeyrek hızda güncellenir. Çözünürlük yalnızca aşağı doğru otomatik iner (zıplama yok).
- Efekt/karakter shader'ları yükleme ekranında `warmup()` ile derlenir. HUD öğelerini `transform` ile hareket ettir (left/top değil).
- Koşma tuşu yok: joystick sabit; az = yürü, çok = koş, sonuna kadar = depar. Joystick dışındaki her dokunuş (saldırı/nişan tuşundan başlayan dahil) kamerayı çevirir.
- Tam ekran DOM katmanı (vignette vb.) koyma: WebView her karede cihaz çözünürlüğünde harmanlar.

## Test
`python3 -m http.server` ile assets klasörünü sun, headless Chrome (Playwright, swiftshader) ile ekran görüntüsü al. Headless ~10 FPS, oyun zamanı yarı hızda akar.

## Oyun tasarımı (Batuhan)
- Prologue: Key West 1986, Sam'in ekibi (Tony, Big Mike, Rico), gym, Tony sopa+silah verir, gece Corleone Beach Club baskını, kaybedilir, Sam ile Miami'ye kaçış.
- Miami (Bölüm 1, henüz yok): boş sahil + büyük yeşil alan (otel zinciri), kulübe, Walmart-çakması market, kara borsa (20:00-04:00), Corleone haracı %30 vs savaş, işçiler/günlük maaş, upgrade, sahildeki kavgalar (müşteriler sadece yumruk, Corleone silahlı).
- Karakterler Schedule 1 tarzı (çizgi yüzlü, kendine has tipler), herkes yazlık giyinir; Corleone'lar Miami Vice usulü (desenli gömlek / pastel ceket).
- His: GTA SA mobile kontroller, Schedule 1 havası, yüksek FPS. Zıplama/yuvarlanma yok. Dövüşte kan, can barı, sert vuruş hissi isteniyor. Grafik kalitesi öncelik.
