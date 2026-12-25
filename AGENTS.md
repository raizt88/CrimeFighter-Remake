# Crime Fighter Remake — Agent-Regeln

Quelle der Wahrheit für Architektur, Stil & Roadmap: `crime_fighter_remake_projekt_handoff_v2.md`.
Ollama-Setup & Modellwahl: `lokales_ollama_setup_f_r_crime_fighter_remake.md`.

## 1. Rollen & Lokale Modelle (RTX 5080 Laptop, 16 GB VRAM)
- **Code / Refactor / Tests:** `mimo-v2.6:9b` (Tool-Call-Smoke-Test grün auf Ollama `0.40.25`, 99 tok/s) oder `qwen3.5:9b` (robuster Fallback, 78,5 tok/s).
- **Game Design, Humor, Coup-JSONs, Zeitungstexte:** `gemma4:12b` (Ausgabe muss gegen `src/data/opportunity.schema.ts` bestehen!).
- **IDE-Autocomplete (FIM):** `qwen2.5-coder:1.5b-base` mit **explizit `num_ctx: 4096`** (nicht global 64K).
- **Harte Architektur-/Debug-Nüsse:** `qwen3.8:27b` (lokal vorhanden, `q8_0` KV-Cache).

## 2. Architektur-Grenzen (mechanisch durch ESLint erzwungen)
- `src/engine/` — **Reines TypeScript (Headless):** NIEMALS `pixi.js`, `react`, `react-dom` oder DOM-APIs importieren. **Kein `Math.random()`** — ausschließlich `createRng(seed)` aus `src/engine/rng.ts`. Frame-/Step-Werte (`dt`) immer begrenzen.
- `src/contracts/` — Geteilte Schnittstellen (`MinigameContext`, `MinigameResult`, `MinigameModule`). Keine Engine-Interna, kein PixiJS, kein React.
- `src/data/` — Datengetriebene Coups/Events als JSON (`src/data/opportunities/*.json`) + Zod-Schemas. Keine UI-/Pixi-Imports.
- `src/minigames/<id>/` — Gekapselte Echtzeit-Arcade-Module (eigener PixiJS-v8-Stage). Pflicht: `mount(...)` + vollständiges `destroy()` (alle Listener, Ticker, Texturen, Container freigeben).
- `src/ui/` — React + Tailwind CSS (nur HUD, Menüs, Zeitung, Schwarzes Brett). Liest nur Snapshots aus `src/engine/` und sendet Commands; keine Spiellogik im React-State und keine direkten Imports in Minispiel-Interna.

## 3. Stil & PixiJS v8 (Pflicht)
- **Nur PixiJS v8:** Nutze die installierten Skills unter `.agents/skills/` (`pixijs-skills`). Kein v7-Code (`beginFill`/`endFill`, `app.view`, synchrones `new Application(...)`). Immer `await app.init({...})`, `app.canvas`, `.rect()/.circle()` → `.fill()/.stroke()`, Options-Objekte.
- **Pixel-Noir-Schutz gegen Mixels:** Feste interne Auflösung `480 × 270` (ganzzahlig skalierbar) + feste Noir-Palette (24–32 Farben). Keine 3D-Engines/Three.js.

## 4. Harte Anti-Vibecoding-Regeln
- **Kein `any`, kein `@ts-ignore` / `@ts-nocheck`, keine leeren `catch {}`-Blöcke.**
- **Kleinste vollständige Änderung:** Wurzelursache beheben statt Workaround. Keine ungefragten Umbauten außerhalb des Tasks.
- **Pflicht-Gate vor „fertig“:**
  ```bash
  npm run check
  ```
  (`tsc --noEmit && eslint . && vitest run`) — eine Aufgabe gilt erst als erledigt, wenn der komplette Befehl Exit-Code `0` liefert.
- **Git-Disziplin:** 1 Feature = 1 kleiner Commit (klarer Betreff). Vor größeren Merges/Umbauten einen frischen Goldfisch-Review (`.agents/skills/goldfisch-review/SKILL.md`) nur über `git diff` + Task-Ziel laufen lassen.
- **Content-JSONs:** Jede neue Datei in `src/data/opportunities/*.json` wird von `tests/guardrails.test.ts` automatisch gegen Zod validiert.
- **Savegames & Determinismus:** Savegames bleiben reine JSON-Snapshots (inkl. RNG-Seed). Balance-/Regeländerungen per headless Simulation mit festem Seed absichern (keine `NaN`, keine negativen Geldbeträge, keine Softlocks).

## 5. Nächste Ausbaustufe (v0.1 Vertical Slice)
- App-Abhängigkeiten erst beim Start von v0.1 ergänzen: `pixi.js`, `react`, `react-dom`, `tailwindcss`, `vite`, `@vitejs/plugin-react`, `@types/react`, `@types/react-dom`.
