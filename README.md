# 🚀 MARS MISSION 3D v2.0 — Full-Scale Starship Architecture (PL / EN)

Pełnoskalowa (`1 jednostka = 1 metr`, `logarithmicDepthBuffer: true`), napędzana fizyką Newtona wizualizacja **3D WebGL2** całej wyprawy załogowej na Marsa — **od zapłonu `T-3 s` na stanowisku Starbase Boca Chica i złapania boostera Super Heavy przez ramiona wieży Mechazilla, przez tankowanie orbitalne w LEO, TMI, transfer Hohmanna, aerodynamiczny *belly-flop* i bazę ISRU na Marsie, aż po start z Marsa, powrotne wejście w atmosferę Ziemi i złapanie Starshipa w wieży Starbase**.

Architektura fizyki startu, atmosfery wzorcowej, shaderów GLSL nieba/globów oraz systemu cząsteczek została oparta na silniku symulatora [`palovlad/studious-doodle`](https://palovlad.github.io/studious-doodle/) i rozbudowana na cały cykl misji Ziemia–Mars–Ziemia.

🔗 **Live Demo (GitHub Pages):** https://palovlad.github.io/mars-mission-3d/

---

## 🇵🇱 Opis projektu (PL)

### Kluczowe funkcje v2.0
- **Prawdziwa skala metryczna 1:1 & Floating Origin (`Float64`):**
  - Rzeczywiste promienie i grawitacja Ziemi ($R_{\oplus} = 6\,371\text{ km}$) oraz Marsa ($R_{\Mars} = 3\,389{,}5\text{ km}$), zestaw **Starship + Super Heavy (`121 m` wysokości, `Ø 9 m`)**, pełnowymiarowe kosmodromy **Starbase Boca Chica** (OLM, 146 m wieża **Mechazilla** z ruchomymi ramionami **Chopsticks**, wieża wodna *deluge*, farma kriogeniczna) oraz **Baza Arcadia Planitia ISRU** na Marsie.
  - Zero zewnętrznych tekstur, plików audio czy CDN-ów — 100% proceduralnych shaderów GLSL (`SKY_FRAG`, `ATMO_FRAG`, `PLANET_FRAG`, `FRAG_FIRE`, `FRAG_SMOKE`) i tekstur `CanvasTexture`.
- **Pełny cykl 6 faz misji oparty na całkowaniu Newtona (`TrajectoryTape`):**
  1. `Starbase Launch, Super Heavy Catch & LEO` — zapłon `T-3 s` 33× Raptor, para wodna *deluge*, *pitch-over*, *Max-Q*, *Hot-Staging* (~68 km), **równoległy powrót Boostera RTLS do ramion Chopsticks** oraz dokowanie 5× tankera na orbicie `200 km` LEO.
  2. `Trans-Mars Injection (TMI)` — zapłon 6× Raptor w perygeum LEO ($\Delta v \approx 3{,}62\text{ km/s}$) i ucieczka hiperboliczna.
  3. `Interplanetary Cruise` — 180-dniowy transfer po elipsie Hohmanna (zbliżenie 1:1 ze *Spin Gravity* lub mapa **Układ**).
  4. `Mars Entry, Belly-Flop & Landing` — wejście `7,5 km/s` na `125 km` w atmosferze $\text{CO}_2$ Marsa, hamowanie brzuchem `70°` z plazmą *bow-shock*, ponaddźwiękowy *Flip-and-Burn* i przyziemienie na 6 nogach przy bazie Arcadia.
  5. `Surface Ops + Sabatier ISRU` — produkcja paliwa $\text{CH}_4/\text{LOX}$ z $\text{CO}_2$ i lodu $\text{H}_2\text{O}$ + odliczanie do okna powrotnego.
  6. `Mars Ascent, Return Cruise & Starbase Catch` — start z Marsa ($\Delta v \approx 5{,}8\text{ km/s}$), 180-dniowy lot powrotny, wejście `11,0 km/s` w atmosferę Ziemi, *belly-flop* nad Boca Chica i **złapanie Starshipa przez ramiona wieży Starbase**.
- **Webcast Telemetria + 5 trybów kamery + Fizyczne Fail States 3D:**
  - Kamery: `Statek` · `Booster` (śledzi Super Heavy aż po złapanie w Chopsticks) · `Wieża` · `Układ` · `Swobodna`.
  - Suwaki (`Siła ciągu`, `Masa cargo`, `Tempo ISRU`, `Kąt wejścia`) bezpośrednio zmieniają całkowaną trajektorię i wywołują fizyczne scenariusze awarii w 3D (utrata Boostera w Zatoce, spalenie TPS z odłamkami `Debris`, odbicie *skip-out* od atmosfery Marsa, krater wraku na Marsie, dryf bez paliwa na orbicie Marsa, opóźnienie okna o `+26 mies.`) + przycisk **`↺ RESET DO MISJI SUKCESU`**.
- **Mobile Pass (Android Chrome):** wszystkie kontrolki dotykowe `≥ 44 px`, dolny dok pod kciuk, *drag-rotate*, *pinch-zoom*, *2× tap reset* oraz adaptacyjny strażnik `QualityGovernor` (`≥ 10 FPS`).

---

## 🇬🇧 Overview (EN)

**Mars Mission 3D v2.0** is a full-scale (`1 unit = 1 meter`, `logarithmicDepthBuffer: true`, `Float64` Floating Origin) Newtonian physics & GLSL WebGL2 simulation of the entire SpaceX Starship Mars round-trip mission — inspired by [`palovlad/studious-doodle`](https://palovlad.github.io/studious-doodle/).

### Local Build & Static Verification
```bash
npm ci
npm run build
python3 -m http.server 8080 --directory dist
```

Released under the [MIT License](./LICENSE).