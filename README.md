# 🚀 MARS MISSION 3D — Starship Architecture (PL / EN)

Interaktywna, statyczna wizualizacja **3D WebGL2** załogowej misji na Marsa według architektury SpaceX / Elona Muska (**Starship + Super Heavy, tankowanie orbitalne w LEO, Trans-Mars Injection, transfer Hohmanna, wejście w atmosferę Marsa *belly-flop* + lądowanie *flip-and-burn*, produkcja paliwa Sabatiera ISRU oraz powrót na Ziemię**).

🔗 **Live Demo (GitHub Pages):** https://palovlad.github.io/mars-mission-3d/

---

## 🇵🇱 Opis projektu (PL)

### Kluczowe funkcje
- **Prawdziwe 3D (Three.js / WebGL2):** proceduralne tekstury Ziemi (kontynenty, oceany, czapy polarne, chmury, atmosfera Rayleigha) i Marsa (rdzawy regolit, obszary bazaltowe, mapa wypukłości, baza ISRU w Arcadia Planitia) generowane całkowicie w kodzie — **zero zewnętrznych assetów, kluczy API ani CDN-ów**.
- **Zestaw Starship (~620 trójkątów):** stalowy kadłub 304L, płytki osłony termicznej, ruchome flapy aerodynamiczne, pierwszy stopień **Super Heavy (33× Raptor)** z kratownicami (*grid fins*) oraz dokujący na orbicie **Orbital Tanker**.
- **6 faz misji ze scrubberem osi czasu:**
  1. `Launch & Orbital Refueling` — start z Ziemi, separacja boostera i dotankowanie CH₄/LOX w LEO.
  2. `Trans-Mars Injection (TMI)` — manewr ucieczkowy ($\Delta v \approx 3{,}6\text{ km/s}$).
  3. `Interplanetary Cruise` — ~6 miesięcy przelotu po elipsie Hohmanna (z opcjonalną rotacją *Spin Gravity*).
  4. `Mars Capture & EDL` — wejście przy 7,5 km/s, hamowanie brzuchem (*belly-flop*) i pionowe przyziemienie *flip-and-burn*.
  5. `Surface Ops + Sabatier ISRU` — synteza metanu i ciekłego tlenu ($\text{CO}_2 + 4\text{H}_2 \rightarrow \text{CH}_4 + 2\text{H}_2\text{O}$) na powierzchni Marsa.
  6. `Return & Earth Landing` — start z Marsa, przelot powrotny i lądowanie w Starbase.
- **Logarytmiczny TIME WARP:** `PAUZA · 1× · 10× · 100× · 1 000× · 10 000×` (6-miesięczny przelot *Cruise* trwa ~30 s przy `10 000×`), zegar misji `D+NNN · hh:mm` oraz automatyczny reset do `1×` przy fazach dokowania i lądowania.
- **Fizyczne ustawienia i scenariusze awarii widoczne w 3D:**
  - `Siła ciągu < 65%` → katastrofa podczas *flip-and-burn* i dymiący wrak w kraterze na Marsie.
  - `Kąt wejścia < -16.5°` (zbyt stromo) → spalenie i dezintegracja w atmosferze Marsa.
  - `Kąt wejścia > -9.0°` (zbyt płytko) → odbicie od atmosfery (*skip-out*) w przestrzeń heliocentryczną.
  - `Masa cargo > 125 t` → wyczerpanie paliwa przy ucieczce z Marsa i bezwładny dryf na orbicie.
  - `Tempo ISRU < 75%` → utrata okna powrotnego i przymusowe opóźnienie o pełną synodykę (`+25,6 mies. / +780 dni`).
  - Przycisk **`↺ RESET DO MISJI SUKCESU`** natychmiast przywraca bezpieczne parametry nominalne.
- **Mobile-first (Android Chrome):** gesty *drag-rotate*, *pinch-zoom*, *double-tap* (reset widoku kamery), dolny pasek pod kciuk, wysuwany drawer ustawień z przyciskami `≥ 44 px` oraz adaptacyjny strażnik wydajności (`QualityGovernor` z automatyczną degradacją detali przy spadku FPS).

### Uruchomienie lokalne
```bash
npm install
npm run dev
```

Budowanie paczki statycznej i test przez lokalny serwer HTTP (zgodnie ze specyfikacją):
```bash
npm run build
python3 -m http.server 8080 --directory dist
```

### Publikacja na GitHub Pages (również z telefonu z Androidem)
1. W przeglądarce mobilnej Chrome otwórz `https://github.com/<user>/<repo>/settings/pages` i w **Build and deployment → Source** wybierz **`GitHub Actions`**.
2. Każdy `git push` na gałąź `main` (lub kliknięcie **Run workflow** w zakładce **Actions** oficjalnej aplikacji **GitHub na Androida**) uruchamia `.github/workflows/deploy.yml` i publikuje katalog `dist/`.

---

## 🇬🇧 Project Overview (EN)

**Mars Mission 3D** is a zero-backend, offline-capable **Three.js / WebGL2** interactive simulation of SpaceX's crewed Starship mission architecture to Mars.

### Highlights
- **100% Procedural Assets (< 250 KB gzipped, limit < 3 MB):** Equirectangular FBM procedural textures for Earth and Mars, procedural low-poly Starship + Super Heavy booster + Orbital Tanker, pooled real-time methalox/plasma/dust particle system, and optional muted-by-default Web Audio engine rumble synthesizer.
- **Interactive Mission Physics:** Scrub across all 6 mission phases, accelerate time logarithmically from `PAUSE` up to `10,000×`, switch between `Ship`, `System`, and `Free` camera modes, and test real failure modes rendered directly in 3D (steep entry burn-up, shallow atmospheric skip-out, low-thrust Mars crash site, overweight return fuel exhaustion, and slow Sabatier ISRU `+26 month` synodic window slip).
- **Mobile & Performance Engineered:** Built for Android Chrome portrait mode (`≥ 44 px` touch controls, thumb-zone timeline dock, collapsible telemetry/settings sheet) with an automatic FPS governor guaranteeing smooth WebGL2 rendering and resilient M7 fallback protection.

### Local Build & Static Verification
```bash
npm ci
npm run build
python3 -m http.server 8080 --directory dist
```

---

## License
Released under the [MIT License](./LICENSE).